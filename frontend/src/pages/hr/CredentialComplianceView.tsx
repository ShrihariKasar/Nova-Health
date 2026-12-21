import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Award,
  Calendar,
  Check,
  CheckCircle,
  Clock,
  Download,
  ExternalLink,
  Eye,
  FileCheck,
  FileText,
  Filter,
  Layers,
  Plus,
  RefreshCw,
  Search,
  Shield,
  ShieldAlert,
  ShieldCheck,
  Upload,
  User,
  Users,
  X
} from 'lucide-react';
import {
  HmsBadge,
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
  HmsTable,
  INPUT,
  PANEL,
  TEXTAREA,
  initialsOf,
  resolveActiveKey,
  type HmsColumn,
  type HmsListRow,
  type HmsTone
} from '../../components/hms';
import { useUiPrefs } from '../../styles/useUiPrefs';
import { T } from '../../styles/tokens';
import { hrCanActIn, hrComplianceTag, hrCredentialFilter, hrSentence } from './hrRules';
import { HrTag } from './hrUi';
import {
  CREDENTIAL_CATEGORY_LABELS,
  CREDENTIAL_STATUS_META,
  hrService,
  serverMessage,
  type ComplianceMatrix,
  type ComplianceMatrixRow,
  type CredentialCategory,
  type CredentialType,
  type StaffCredential
} from '../../services/hrService';

interface CredentialComplianceViewProps {
  notify: (msg: string, tone?: 'success' | 'error') => void;
  /** new look: ?f= from "Today's HR work" (PENDING_VERIFICATION opens the queue, EXPIRED the matrix on that chip) */
  filter?: string;
  /** new look: the person's HR capabilities (Record needs hr.manage_credentials; Verify needs hr.verify_credentials or hr.manage_credentials) */
  caps?: string[];
  /** a Department Admin's own departments: they record and verify credentials there too (server rule) */
  myDepartments?: string[];
}

/** New look: "Lab tech" from "LAB_TECH". */
const roleWord = (code: string) => { const w = code.replace(/_/g, ' ').toLowerCase(); return w.charAt(0).toUpperCase() + w.slice(1); };

/** New look: the server sends missing / expiring / expired types as plain names (the type in hrService says objects): read both. */
const namesOf = (list: unknown[]) => list.map((t) => (typeof t === 'string' ? t : (t as { name?: string })?.name || '')).filter(Boolean).join(', ');

const formatDate = (s?: string | null) => {
  if (!s) return '—';
  try {
    return new Date(s).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
  } catch {
    return s;
  }
};

export const CredentialComplianceView: React.FC<CredentialComplianceViewProps> = ({ notify, filter, caps, myDepartments }) => {
  const v2 = useUiPrefs().theme === 'v2';
  const [activeSubtab, setActiveSubtab] = useState<'MATRIX' | 'QUEUE' | 'CATALOGUE'>(hrCredentialFilter(filter).tab);
  // new look: matrix chip, the row open in the side panel, queue search
  const [matrixPill, setMatrixPill] = useState(hrCredentialFilter(filter).pill);
  const [picked, setPicked] = useState<string | null>(null);
  const [queueSearch, setQueueSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Data states
  const [matrix, setMatrix] = useState<ComplianceMatrix | null>(null);
  const [verifications, setVerifications] = useState<StaffCredential[]>([]);
  const [types, setTypes] = useState<CredentialType[]>([]);

  // Filter states
  const [selectedDept, setSelectedDept] = useState<string>('');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'COMPLIANT' | 'EXPIRING_SOON' | 'NON_COMPLIANT'>('ALL');

  // Modal states
  const [selectedWorker, setSelectedWorker] = useState<ComplianceMatrixRow | null>(null);
  const [isRecordModalOpen, setIsRecordModalOpen] = useState(false);
  const [recordWorkerId, setRecordWorkerId] = useState<string>('');
  const [recordTypeCode, setRecordTypeCode] = useState<string>('');
  const [recordNumber, setRecordNumber] = useState<string>('');
  const [recordAuthority, setRecordAuthority] = useState<string>('');
  const [recordIssuedDate, setRecordIssuedDate] = useState<string>('');
  const [recordExpiresOn, setRecordExpiresOn] = useState<string>('');
  const [recordNote, setRecordNote] = useState<string>('');
  const [recordFile, setRecordFile] = useState<File | null>(null);
  const [submittingRecord, setSubmittingRecord] = useState(false);
  const [recordError, setRecordError] = useState<string | null>(null);

  // Verification decision modal state
  const [decisionItem, setDecisionItem] = useState<{ cred: StaffCredential; approve: boolean } | null>(null);
  const [decisionNote, setDecisionNote] = useState<string>('');
  const [deciding, setDeciding] = useState(false);
  const [decisionError, setDecisionError] = useState<string | null>(null);

  const loadData = useCallback(async (isRefresh = false) => {
    if (isRefresh) setRefreshing(true);
    else setLoading(true);
    setError(null);
    try {
      const [matrixRes, queueRes, typesRes] = await Promise.all([
        hrService.complianceMatrix(selectedDept ? { department: selectedDept } : undefined),
        hrService.pendingCredentialVerifications(selectedDept ? { department: selectedDept } : undefined),
        hrService.credentialTypes()
      ]);
      setMatrix(matrixRes);
      setVerifications(queueRes);
      setTypes(typesRes);
    } catch (err) {
      setError(serverMessage(err, 'Failed to load credentials and statutory compliance data.'));
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [selectedDept]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  // Filtered workers list for Matrix
  const filteredRows = useMemo(() => {
    if (!matrix?.rows) return [];
    return matrix.rows.filter((row) => {
      if (statusFilter !== 'ALL' && row.compliance.status !== statusFilter) return false;
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        const matchName = row.workerName.toLowerCase().includes(q);
        const matchCode = row.workerCode.toLowerCase().includes(q);
        const matchDesig = (row.designation || '').toLowerCase().includes(q);
        const matchCred = row.credentials.some((c) => c.number.toLowerCase().includes(q) || c.typeName.toLowerCase().includes(q));
        if (!matchName && !matchCode && !matchDesig && !matchCred) return false;
      }
      return true;
    });
  }, [matrix, statusFilter, searchQuery]);

  // Department options from matrix rows
  const departmentsList = useMemo(() => {
    if (!matrix?.rows) return [];
    const depts = new Map<string, string>();
    matrix.rows.forEach((r) => {
      if (r.departmentCode && r.department) {
        depts.set(r.departmentCode, r.department);
      }
    });
    return Array.from(depts.entries()).map(([code, name]) => ({ code, name }));
  }, [matrix]);

  // Open direct record modal
  const handleOpenRecord = (workerId?: string) => {
    setRecordWorkerId(workerId || (selectedWorker ? selectedWorker.workerId : ''));
    setRecordTypeCode(types[0]?.code || '');
    setRecordNumber('');
    setRecordAuthority(types[0]?.issuingBodyDefault || '');
    setRecordIssuedDate('');
    setRecordExpiresOn('');
    setRecordNote('');
    setRecordFile(null);
    setRecordError(null);
    setIsRecordModalOpen(true);
  };

  const handleRecordTypeChange = (code: string) => {
    setRecordTypeCode(code);
    const found = types.find((t) => t.code === code);
    if (found?.issuingBodyDefault) {
      setRecordAuthority(found.issuingBodyDefault);
    }
  };

  const handleRecordSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!recordWorkerId) {
      setRecordError('Please select an employee.');
      return;
    }
    if (!recordTypeCode) {
      setRecordError('Please select a credential type.');
      return;
    }
    if (!recordNumber.trim()) {
      setRecordError('Please enter the registration / licence number.');
      return;
    }

    setSubmittingRecord(true);
    setRecordError(null);
    try {
      const form = new FormData();
      form.append('workerId', recordWorkerId);
      form.append('typeCode', recordTypeCode);
      form.append('number', recordNumber.trim());
      if (recordAuthority.trim()) form.append('issuingAuthority', recordAuthority.trim());
      if (recordIssuedDate) form.append('issuedDate', recordIssuedDate);
      if (recordExpiresOn) form.append('expiresOn', recordExpiresOn);
      if (recordNote.trim()) form.append('verificationNote', recordNote.trim());
      form.append('verificationStatus', 'VERIFIED');
      if (recordFile) form.append('document', recordFile);

      await hrService.recordStaffCredential(form);
      notify('Credential recorded and marked as verified in compliance ledger.', 'success');
      setIsRecordModalOpen(false);
      await loadData(true);

      // Refresh currently selected worker in modal if open
      if (selectedWorker) {
        const updatedMatrix = await hrService.complianceMatrix(selectedDept ? { department: selectedDept } : undefined);
        const refreshedWorker = updatedMatrix.rows.find((r) => r.workerId === selectedWorker.workerId);
        if (refreshedWorker) setSelectedWorker(refreshedWorker);
      }
    } catch (err) {
      setRecordError(serverMessage(err, 'Failed to record credential.'));
    } finally {
      setSubmittingRecord(false);
    }
  };

  const handleDecisionSubmit = async () => {
    if (!decisionItem) return;
    setDeciding(true);
    setDecisionError(null);
    try {
      await hrService.decideCredentialVerification(
        decisionItem.cred.id,
        decisionItem.approve,
        decisionNote.trim()
      );
      notify(
        decisionItem.approve
          ? `Verified ${decisionItem.cred.typeName} for ${decisionItem.cred.workerName}.`
          : `Rejected verification for ${decisionItem.cred.typeName}.`,
        decisionItem.approve ? 'success' : undefined
      );
      setDecisionItem(null);
      setDecisionNote('');
      await loadData(true);
    } catch (err) {
      setDecisionError(serverMessage(err, 'Failed to record verification decision.'));
    } finally {
      setDeciding(false);
    }
  };

  // the worker, record and verification dialogs, shared by both looks
  const dialogs = (
    <>
      {/* MODAL 1: WORKER CREDENTIAL DETAILS & RECORD DRAWER */}
      {selectedWorker && (
        <HmsModal
          title={`${selectedWorker.workerName} · Credentials & Compliance`}
          onClose={() => setSelectedWorker(null)}
          width={760}
          description={`${selectedWorker.workerCode} · ${selectedWorker.roleLabel || selectedWorker.role} · ${selectedWorker.department}`}
          footer={
            <div style={{ display: 'flex', justifyContent: 'space-between', width: '100%', alignItems: 'center' }}>
              <HmsButton variant="primary" icon={Plus} onClick={() => handleOpenRecord(selectedWorker.workerId)}>
                Record / Renew Credential
              </HmsButton>
              <HmsButton onClick={() => setSelectedWorker(null)}>Close</HmsButton>
            </div>
          }
        >
          <div style={{ display: 'flex', flexDirection: 'column', gap: '18px' }}>
            {/* Status Alert Banner */}
            {selectedWorker.compliance.status === 'NON_COMPLIANT' && (
              <HmsNotice tone="red">
                <strong>Mandatory Statutory Non-Compliance:</strong> Missing council/statutory registration for role{' '}
                {selectedWorker.roleLabel || selectedWorker.role}. Advisory warnings are posted to department rosters.
              </HmsNotice>
            )}
            {selectedWorker.compliance.status === 'EXPIRING_SOON' && (
              <HmsNotice tone="amber">
                <strong>Licence Expiration Warning:</strong> One or more mandatory licences expire within 30 days. Please
                prompt employee for renewal submission.
              </HmsNotice>
            )}

            {/* Held Credentials Section */}
            <HmsSection title="Recorded Credentials">
              {selectedWorker.credentials.length === 0 ? (
                <HmsEmpty>No statutory credentials or registrations currently on file.</HmsEmpty>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                  {selectedWorker.credentials.map((c) => {
                    const meta = CREDENTIAL_STATUS_META[c.status] || CREDENTIAL_STATUS_META.VALID;
                    return (
                      <div
                        key={c.id}
                        style={{
                          border: `1px solid ${meta.border}`,
                          backgroundColor: meta.bg,
                          borderRadius: '10px',
                          padding: '14px 16px',
                        }}
                      >
                        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '6px' }}>
                          <span style={{ fontWeight: 700, fontSize: '14px', color: '#0f172a' }}>{c.typeName}</span>
                          <span
                            style={{
                              backgroundColor: '#ffffff',
                              color: meta.color,
                              border: `1px solid ${meta.border}`,
                              borderRadius: '6px',
                              padding: '2px 8px',
                              fontSize: '11px',
                              fontWeight: 700,
                            }}
                          >
                            {meta.label}
                          </span>
                        </div>

                        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: '8px', fontSize: '12px', color: '#334155' }}>
                          <div><strong>Registration No:</strong> {c.number}</div>
                          <div><strong>Issuing Body:</strong> {c.issuingAuthority || '—'}</div>
                          <div><strong>Valid Till:</strong> {formatDate(c.expiresOn)}</div>
                          <div><strong>Issued Date:</strong> {formatDate(c.issuedDate)}</div>
                        </div>

                        {c.verificationNote && (
                          <div style={{ marginTop: '8px', fontSize: '12px', color: '#475569', fontStyle: 'italic' }}>
                            Note: {c.verificationNote}
                          </div>
                        )}

                        {c.verifiedBy && (
                          <div style={{ marginTop: '6px', fontSize: '11px', color: '#64748b' }}>
                            Verified on {formatDate(c.verifiedAt)} by {c.verifiedBy}
                          </div>
                        )}

                        {c.documentRef && (
                          <div style={{ marginTop: '10px' }}>
                            <a
                              href={c.documentRef}
                              target="_blank"
                              rel="noopener noreferrer"
                              style={{
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: '6px',
                                fontSize: '12px',
                                fontWeight: 600,
                                color: '#2563eb',
                                textDecoration: 'none',
                              }}
                            >
                              <ExternalLink size={13} />
                              <span>View Certificate Document</span>
                            </a>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </HmsSection>
          </div>
        </HmsModal>
      )}

      {/* MODAL 2: RECORD / RENEW CREDENTIAL */}
      {isRecordModalOpen && (
        <HmsModal
          title="Record Staff Credential"
          onClose={() => setIsRecordModalOpen(false)}
          busy={submittingRecord}
          width={640}
          description="Directly log or renew a professional council registration, radiation safety badge, or statutory licence."
          footer={
            <>
              <HmsButton onClick={() => setIsRecordModalOpen(false)} disabled={submittingRecord}>
                Cancel
              </HmsButton>
              <HmsButton variant="primary" disabled={submittingRecord} onClick={handleRecordSubmit}>
                {submittingRecord ? 'Saving…' : 'Record & Verify'}
              </HmsButton>
            </>
          }
        >
          <form onSubmit={handleRecordSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
            <HmsField label="Employee" htmlFor="rec-worker" required>
              <select
                id="rec-worker"
                style={INPUT}
                value={recordWorkerId}
                onChange={(e) => setRecordWorkerId(e.target.value)}
                disabled={submittingRecord}
              >
                <option value="">Select Employee…</option>
                {matrix?.rows.map((r) => (
                  <option key={r.workerId} value={r.workerId}>
                    {r.workerName} ({r.workerCode} · {r.department})
                  </option>
                ))}
              </select>
            </HmsField>

            <HmsField label="Credential / Statutory Type" htmlFor="rec-type" required>
              <select
                id="rec-type"
                style={INPUT}
                value={recordTypeCode}
                onChange={(e) => handleRecordTypeChange(e.target.value)}
                disabled={submittingRecord}
              >
                {types.map((t) => (
                  <option key={t.code} value={t.code}>
                    {t.name} ({t.categoryLabel || t.category})
                  </option>
                ))}
              </select>
            </HmsField>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: '12px' }}>
              <HmsField label="Licence / Registration Number" htmlFor="rec-num" required hint="e.g. MCI-2018-94821">
                <input
                  id="rec-num"
                  style={INPUT}
                  value={recordNumber}
                  onChange={(e) => setRecordNumber(e.target.value)}
                  placeholder="Official licence or certificate ID"
                  disabled={submittingRecord}
                />
              </HmsField>

              <HmsField label="Issuing Body / Council" htmlFor="rec-auth" hint="e.g. State Medical Council">
                <input
                  id="rec-auth"
                  style={INPUT}
                  value={recordAuthority}
                  onChange={(e) => setRecordAuthority(e.target.value)}
                  disabled={submittingRecord}
                />
              </HmsField>

              <HmsField label="Date of Issue" htmlFor="rec-iss">
                <input
                  id="rec-iss"
                  type="date"
                  style={INPUT}
                  value={recordIssuedDate}
                  onChange={(e) => setRecordIssuedDate(e.target.value)}
                  disabled={submittingRecord}
                />
              </HmsField>

              <HmsField label="Valid Till / Expiry Date" htmlFor="rec-exp" hint="Leave blank if permanent">
                <input
                  id="rec-exp"
                  type="date"
                  style={INPUT}
                  value={recordExpiresOn}
                  onChange={(e) => setRecordExpiresOn(e.target.value)}
                  disabled={submittingRecord}
                />
              </HmsField>
            </div>

            <HmsField label="Certificate / Proof Document" htmlFor="rec-file" hint="PDF or JPG up to 10MB">
              <input
                id="rec-file"
                type="file"
                accept=".pdf,.jpg,.jpeg,.png"
                style={{ ...INPUT, padding: '7px 12px' }}
                onChange={(e) => setRecordFile(e.target.files?.[0] || null)}
                disabled={submittingRecord}
              />
            </HmsField>

            <HmsField label="Verification Note / Audit Comment" htmlFor="rec-note">
              <textarea
                id="rec-note"
                style={TEXTAREA}
                value={recordNote}
                onChange={(e) => setRecordNote(e.target.value)}
                placeholder="Optional verification remarks or document vault reference"
                disabled={submittingRecord}
              />
            </HmsField>

            {recordError && (
              <div role="alert" style={{ color: '#dc2626', fontSize: '13px' }}>
                {recordError}
              </div>
            )}
          </form>
        </HmsModal>
      )}

      {/* MODAL 3: DECISION ON VERIFICATION QUEUE */}
      {decisionItem && (
        <HmsModal
          title={decisionItem.approve ? 'Approve Statutory Credential' : 'Reject Credential Verification'}
          onClose={() => setDecisionItem(null)}
          busy={deciding}
          width={540}
          description={`Review for ${decisionItem.cred.typeName} submitted by ${decisionItem.cred.workerName}.`}
          footer={
            <>
              <HmsButton onClick={() => setDecisionItem(null)} disabled={deciding}>
                Cancel
              </HmsButton>
              <HmsButton
                variant={decisionItem.approve ? 'primary' : 'danger'}
                disabled={deciding}
                onClick={handleDecisionSubmit}
              >
                {deciding ? 'Recording…' : decisionItem.approve ? 'Approve & Mark Verified' : 'Reject Submission'}
              </HmsButton>
            </>
          }
        >
          <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
            <div style={{ fontSize: '13px', color: '#475569', lineHeight: 1.5 }}>
              {decisionItem.approve
                ? 'Approving this credential will mark it active in the hospital compliance matrix and synchronize with the staff member’s profile.'
                : 'Rejecting this credential will return it to the staff member with your notes so they can re-upload with correct documentation.'}
            </div>

            <HmsField label="Decision Note / Reason" htmlFor="dec-note" required={!decisionItem.approve}>
              <textarea
                id="dec-note"
                style={TEXTAREA}
                value={decisionNote}
                onChange={(e) => setDecisionNote(e.target.value)}
                placeholder={decisionItem.approve ? 'e.g. Verified with state council portal.' : 'State reason for rejection…'}
                disabled={deciding}
              />
            </HmsField>

            {decisionError && (
              <div role="alert" style={{ color: '#dc2626', fontSize: '13px' }}>
                {decisionError}
              </div>
            )}
          </div>
        </HmsModal>
      )}
    </>
  );

  if (v2) {
    const canRecord = !!caps?.includes('hr.manage_credentials');
    const canVerify = !!caps?.some((c) => c === 'hr.verify_credentials' || c === 'hr.manage_credentials');
    const ownDept = (code?: string) => hrCanActIn(undefined, '', myDepartments, code);
    const rowsAll = matrix?.rows || [];
    const credPill = (c: StaffCredential) => {
      const meta = CREDENTIAL_STATUS_META[c.status] || CREDENTIAL_STATUS_META.VALID;
      return <HrTag tone={meta.tone}>{hrSentence(meta.label)}</HrTag>;
    };
    const proofLink = (href: string | null, text: string) => (href ? (
      <a href={href} target="_blank" rel="noopener noreferrer" style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', fontWeight: 600, color: T['primary-strong'] }}>
        <ExternalLink size={13} aria-hidden /> {text}
      </a>
    ) : null);

    let body: React.ReactNode;
    if (activeSubtab === 'MATRIX') {
      const q = searchQuery.trim().toLowerCase();
      const inPill = (r: ComplianceMatrixRow) => (matrixPill === 'ALL' ? true : matrixPill === 'EXPIRED' ? r.compliance.expiredCount > 0 : r.compliance.status === matrixPill);
      const searchHit = (r: ComplianceMatrixRow) => !q || `${r.workerName} ${r.workerCode} ${r.designation || ''} ${r.credentials.map((c) => `${c.number} ${c.typeName}`).join(' ')}`.toLowerCase().includes(q);
      const count = (f: (r: ComplianceMatrixRow) => boolean) => rowsAll.filter(f).length;
      const nNon = count((r) => r.compliance.status === 'NON_COMPLIANT');
      const nExp = count((r) => r.compliance.status === 'EXPIRING_SOON');
      const nExpired = count((r) => r.compliance.expiredCount > 0);
      const list: HmsListRow[] = rowsAll.filter((r) => inPill(r) && searchHit(r)).map((r) => {
        const t = hrComplianceTag(r.compliance.status);
        return {
          key: r.workerId, title: r.workerName, sub: `${r.workerCode}${r.roleLabel || r.role ? ` · ${r.roleLabel || r.role}` : ''}`,
          metaLeft: r.department || '—',
          metaRight: r.compliance.totalRequired === 0 ? 'No mandatory licence' : `${r.compliance.activeCount} of ${r.compliance.totalRequired} met`,
          badge: <HrTag tone={t.tone}>{t.label}</HrTag>,
        };
      });
      const activeKey = resolveActiveKey(list, picked);
      const r = rowsAll.find((x) => x.workerId === activeKey);
      body = (
        <HmsMasterDetail listId="hr-credentials-matrix" title="Compliance matrix" total={rowsAll.length} rows={list}
          search={searchQuery} onSearch={setSearchQuery} searchPlaceholder="Search staff name, code, designation or licence number"
          description="Each staff member against the licences their role must hold."
          pills={[
            { key: 'ALL', label: 'All', count: rowsAll.length },
            { key: 'NON_COMPLIANT', label: 'Non-compliant', count: nNon, tone: nNon ? 'red' as const : undefined },
            { key: 'EXPIRED', label: 'Expired credential', count: nExpired, tone: nExpired ? 'red' as const : undefined },
            { key: 'EXPIRING_SOON', label: 'Expiring in 30 days', count: nExp, tone: nExp ? 'amber' as const : undefined },
            { key: 'COMPLIANT', label: 'Compliant', count: count((x) => x.compliance.status === 'COMPLIANT') },
          ].filter((pl) => pl.key === 'ALL' || pl.count > 0 || pl.key === matrixPill)}
          activePill={matrixPill} onPill={(k) => { setMatrixPill(k); setPicked(null); }} selectedKey={activeKey} onSelect={setPicked}
          leftExtra={<div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
            <div style={{ display: 'flex' }}>
              <select aria-label="Department" value={selectedDept} onChange={(e) => { setSelectedDept(e.target.value); setPicked(null); }} style={{ ...INPUT, width: 'auto', minWidth: '200px' }}>
                <option value="">All departments</option>
                {departmentsList.map((d) => <option key={d.code} value={d.code}>{d.name}</option>)}
              </select>
            </div>
            {matrix && <div style={{ fontSize: '13px', color: T['text-secondary'] }}>
              {matrix.kpis.complianceRate}% compliant · {matrix.kpis.compliantStaff} of {matrix.kpis.totalStaff} staff hold every licence their role needs
            </div>}
          </div>}
          layout="table" tableHeaders={{ title: 'Staff member', metaLeft: 'Department', metaRight: 'Mandatory licences', badge: 'Compliance' }}
          primaryLabel="open" detailLabel="Staff credentials"
          emptyText={loading ? 'Loading…' : q || matrixPill !== 'ALL' ? 'No staff match this search or filter.' : 'No staff records yet.'}
          renderDetail={() => {
            if (!r) return <HmsEmpty>{list.length ? 'Select a staff member.' : 'Nothing to show.'}</HmsEmpty>;
            const c = r.compliance;
            const t = hrComplianceTag(c.status);
            return (
              <>
                <HmsDetailHeader icon={ShieldCheck} title={r.workerName} badge={<HrTag tone={t.tone}>{t.label}</HrTag>}
                  subtitle={[r.workerCode, r.roleLabel || r.role, r.department].filter(Boolean).join(' · ')} />
                <HmsDetailBody>
                  {c.missingTypes.length > 0 && <HmsNotice tone="red">Missing for this role: {namesOf(c.missingTypes)}.</HmsNotice>}
                  {c.expiredTypes.length > 0 && <HmsNotice tone="red">Expired: {namesOf(c.expiredTypes)}.</HmsNotice>}
                  {c.expiringTypes.length > 0 && <HmsNotice tone="amber">Expiring within 30 days: {namesOf(c.expiringTypes)}. Ask for the renewal.</HmsNotice>}
                  <HmsSection title={`Recorded credentials (${r.credentials.length})`}>
                    {r.credentials.length === 0 ? <HmsEmpty>No credentials on file.</HmsEmpty> : r.credentials.map((cr, i) => (
                      <HmsRow key={cr.id} last={i === r.credentials.length - 1} label={cr.typeName} value={credPill(cr)}
                        hint={<>
                          {cr.number}{cr.issuingAuthority ? ` · ${cr.issuingAuthority}` : ''} · valid till {formatDate(cr.expiresOn)}
                          {cr.verifiedBy ? ` · verified ${formatDate(cr.verifiedAt)} by ${cr.verifiedBy}` : ''}
                          {cr.verificationNote ? <><br />{cr.verificationNote}</> : null}
                          {cr.documentRef ? <><br />{proofLink(cr.documentRef, 'View certificate')}</> : null}
                        </>} />
                    ))}
                  </HmsSection>
                </HmsDetailBody>
                {(canRecord || ownDept(r.departmentCode)) && (
                  <HmsDetailFooter>
                    <HmsButton variant="primary" icon={Plus} onClick={() => handleOpenRecord(r.workerId)}>Record / renew credential</HmsButton>
                  </HmsDetailFooter>
                )}
              </>
            );
          }}
        />
      );
    } else if (activeSubtab === 'QUEUE') {
      const q = queueSearch.trim().toLowerCase();
      const list: HmsListRow[] = verifications
        .filter((c) => !q || `${c.workerName || ''} ${c.workerCode || ''} ${c.typeName} ${c.number} ${c.department || ''}`.toLowerCase().includes(q))
        .map((c) => ({
          key: c.id, title: c.workerName || 'Staff member', sub: [c.workerCode, c.department].filter(Boolean).join(' · '),
          metaLeft: c.typeName, metaRight: `${c.number} · valid till ${formatDate(c.expiresOn)}`,
          badge: credPill(c),
        }));
      const activeKey = resolveActiveKey(list, picked);
      const c = verifications.find((x) => x.id === activeKey);
      body = (
        <HmsMasterDetail listId="hr-credentials-queue" title="Verification queue" total={verifications.length} rows={list}
          search={queueSearch} onSearch={setQueueSearch} searchPlaceholder="Search staff, credential or number"
          description="Certificates and council registrations uploaded by staff, waiting to be checked."
          selectedKey={activeKey} onSelect={setPicked}
          layout="table" tableHeaders={{ title: 'Staff member', metaLeft: 'Credential', metaRight: 'Number · valid till', badge: 'Status' }}
          primaryLabel="open" detailLabel="Credential to verify"
          emptyText={q ? 'No credentials match this search.' : 'Nothing to verify. Every uploaded certificate has been checked.'}
          renderDetail={() => {
            if (!c) return <HmsEmpty>{list.length ? 'Select a credential.' : 'Nothing to show.'}</HmsEmpty>;
            return (
              <>
                <HmsDetailHeader icon={Award} title={c.typeName} badge={credPill(c)} subtitle={[c.workerName, c.workerCode, c.department].filter(Boolean).join(' · ')} />
                <HmsDetailBody>
                  <HmsSection title="Credential">
                    <HmsRow label="Number" value={c.number} />
                    <HmsRow label="Issuing body" value={c.issuingAuthority || '—'} />
                    <HmsRow label="Issued" value={formatDate(c.issuedDate)} />
                    <HmsRow label="Valid till" value={formatDate(c.expiresOn)} last={!c.verificationNote && !c.documentRef} />
                    {c.verificationNote && <HmsRow label="Note" hint={c.verificationNote} value="" last={!c.documentRef} />}
                    {c.documentRef && <HmsRow label="Proof" value={proofLink(c.documentRef, 'View proof')} last />}
                  </HmsSection>
                </HmsDetailBody>
                {(canVerify || ownDept(c.departmentCode)) && (
                  <HmsDetailFooter>
                    <HmsButton variant="primary" icon={Check} onClick={() => { setDecisionItem({ cred: c, approve: true }); setDecisionNote(''); setDecisionError(null); }}>Verify & approve</HmsButton>
                    <HmsButton variant="danger" icon={X} onClick={() => { setDecisionItem({ cred: c, approve: false }); setDecisionNote(''); setDecisionError(null); }}>Reject</HmsButton>
                  </HmsDetailFooter>
                )}
              </>
            );
          }}
        />
      );
    } else {
      const cols: HmsColumn<CredentialType>[] = [
        { key: 'name', header: 'Credential', render: (t) => (
          <div><div style={{ fontWeight: 600 }}>{t.name}</div>{t.description && <div style={{ fontSize: '12px', color: T['text-secondary'] }}>{t.description}</div>}</div>
        ) },
        { key: 'cat', header: 'Category', render: (t) => t.categoryLabel || t.category },
        { key: 'valid', header: 'Validity', align: 'right', render: (t) => `${t.validityYears} yr` },
        { key: 'body', header: 'Default issuing body', render: (t) => t.issuingBodyDefault || '—' },
        { key: 'roles', header: 'Mandatory for', render: (t) => (t.mandatoryRoles.length ? t.mandatoryRoles.map(roleWord).join(', ') : 'Advisory') },
      ];
      body = <HmsTable<CredentialType> caption={`Statutory catalogue (${types.length})`} showCaption columns={cols} rows={types} rowKey={(t) => t.id} loading={loading} empty="No credential types set up." />;
    }

    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: '14px', minWidth: 0 }}>
        {error && <HmsNotice tone="red">{error}</HmsNotice>}
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '12px', flexWrap: 'wrap' }}>
          <HmsCountChips label="Credential lists" value={activeSubtab} onChange={(t) => { setActiveSubtab(t as typeof activeSubtab); setPicked(null); }} items={[
            { key: 'MATRIX', label: 'Compliance matrix', count: matrix ? rowsAll.length : null },
            { key: 'QUEUE', label: 'Verification queue', count: matrix ? verifications.length : null, state: verifications.length ? 'waiting' : undefined },
            { key: 'CATALOGUE', label: 'Statutory catalogue', count: matrix ? types.length : null },
          ]} />
          <div style={{ display: 'flex', gap: '8px' }}>
            <HmsButton variant="ghost" icon={RefreshCw} onClick={() => void loadData(true)} disabled={refreshing}>{refreshing ? 'Refreshing…' : 'Refresh'}</HmsButton>
            {(canRecord || !!myDepartments?.length) && <HmsButton icon={Plus} onClick={() => handleOpenRecord()} disabled={!matrix}>Record credential</HmsButton>}
          </div>
        </div>
        {body}
        {dialogs}
      </div>
    );
  }

  if (loading) {
    return (
      <div style={{ padding: '60px 0', textAlign: 'center', color: '#64748b' }}>
        <RefreshCw size={32} style={{ margin: '0 auto 12px', animation: 'spin 1s linear infinite' }} />
        <div style={{ fontSize: '15px', fontWeight: 500 }}>Loading credentials and statutory compliance ledger…</div>
      </div>
    );
  }

  if (error && !matrix) {
    return (
      <div style={{ padding: '24px', backgroundColor: '#fef2f2', border: '1px solid #fecaca', borderRadius: '12px', color: '#dc2626' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '8px', fontWeight: 700 }}>
          <AlertTriangle size={18} />
          <span>Error loading compliance ledger</span>
        </div>
        <div>{error}</div>
        <HmsButton style={{ marginTop: '12px' }} onClick={() => void loadData()}>Retry</HmsButton>
      </div>
    );
  }

  const kpis = matrix?.kpis || {
    totalStaff: 0,
    compliantStaff: 0,
    expiringStaff: 0,
    nonCompliantStaff: 0,
    complianceRate: 100,
    pendingVerifications: 0,
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
      {/* Top Compliance Health Strip */}
      <div
        style={{
          ...PANEL,
          padding: '20px 24px',
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))',
          gap: '20px',
          alignItems: 'center',
          background: 'linear-gradient(180deg, #ffffff 0%, #f8fafc 100%)',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '14px', borderRight: '1px solid #e2e8f0', paddingRight: '16px' }}>
          <div
            style={{
              width: '52px',
              height: '52px',
              borderRadius: '12px',
              backgroundColor: kpis.complianceRate >= 90 ? '#f0fdf4' : kpis.complianceRate >= 75 ? '#fffbeb' : '#fef2f2',
              border: `1px solid ${kpis.complianceRate >= 90 ? '#bbf7d0' : kpis.complianceRate >= 75 ? '#fde68a' : '#fecaca'}`,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              color: kpis.complianceRate >= 90 ? '#16a34a' : kpis.complianceRate >= 75 ? '#d97706' : '#dc2626',
            }}
          >
            <ShieldCheck size={28} />
          </div>
          <div>
            <div style={{ fontSize: '11px', fontWeight: 700, color: '#64748b', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
              Hospital Compliance Rate
            </div>
            <div style={{ fontSize: '26px', fontWeight: 800, color: kpis.complianceRate >= 90 ? '#15803d' : kpis.complianceRate >= 75 ? '#b45309' : '#dc2626' }}>
              {kpis.complianceRate}%
            </div>
            <div style={{ fontSize: '12px', color: '#64748b' }}>
              {kpis.compliantStaff} of {kpis.totalStaff} staff fully compliant
            </div>
          </div>
        </div>

        <div>
          <div style={{ fontSize: '11px', fontWeight: 700, color: '#64748b', textTransform: 'uppercase' }}>
            Expiring Within 30 Days
          </div>
          <div style={{ fontSize: '22px', fontWeight: 700, color: kpis.expiringStaff > 0 ? '#d97706' : '#1e293b' }}>
            {kpis.expiringStaff}
          </div>
          <div style={{ fontSize: '12px', color: '#64748b' }}>
            {kpis.expiringStaff > 0 ? 'Urgent renewal required' : 'All licences current'}
          </div>
        </div>

        <div>
          <div style={{ fontSize: '11px', fontWeight: 700, color: '#64748b', textTransform: 'uppercase' }}>
            Non-Compliant / Missing
          </div>
          <div style={{ fontSize: '22px', fontWeight: 700, color: kpis.nonCompliantStaff > 0 ? '#dc2626' : '#1e293b' }}>
            {kpis.nonCompliantStaff}
          </div>
          <div style={{ fontSize: '12px', color: '#64748b' }}>
            {kpis.nonCompliantStaff > 0 ? 'Mandatory registration absent' : 'Zero statutory breaches'}
          </div>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            <span style={{ fontSize: '11px', fontWeight: 700, color: '#64748b', textTransform: 'uppercase' }}>
              Verification Queue
            </span>
            {kpis.pendingVerifications > 0 && (
              <span
                style={{
                  backgroundColor: '#eff6ff',
                  color: '#2563eb',
                  border: '1px solid #bfdbfe',
                  borderRadius: '10px',
                  padding: '1px 8px',
                  fontSize: '11px',
                  fontWeight: 700,
                }}
              >
                {kpis.pendingVerifications} PENDING
              </span>
            )}
          </div>
          <div style={{ display: 'flex', gap: '8px' }}>
            <HmsButton
              size="sm"
              variant={activeSubtab === 'QUEUE' ? 'primary' : undefined}
              onClick={() => setActiveSubtab('QUEUE')}
            >
              Review Queue ({kpis.pendingVerifications})
            </HmsButton>
            <HmsButton size="sm" variant="primary" icon={Plus} onClick={() => handleOpenRecord()}>
              Record Credential
            </HmsButton>
          </div>
        </div>
      </div>

      {/* Subtab Navigation and Filter Bar */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: '12px',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          <button
            onClick={() => setActiveSubtab('MATRIX')}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '6px',
              padding: '8px 16px',
              borderRadius: '8px',
              fontSize: '13px',
              fontWeight: 700,
              border: activeSubtab === 'MATRIX' ? '1px solid #2563eb' : '1px solid #e2e8f0',
              backgroundColor: activeSubtab === 'MATRIX' ? '#eff6ff' : '#ffffff',
              color: activeSubtab === 'MATRIX' ? '#1d4ed8' : '#64748b',
              cursor: 'pointer',
            }}
          >
            <Users size={15} />
            <span>Compliance Matrix</span>
          </button>

          <button
            onClick={() => setActiveSubtab('QUEUE')}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '6px',
              padding: '8px 16px',
              borderRadius: '8px',
              fontSize: '13px',
              fontWeight: 700,
              border: activeSubtab === 'QUEUE' ? '1px solid #2563eb' : '1px solid #e2e8f0',
              backgroundColor: activeSubtab === 'QUEUE' ? '#eff6ff' : '#ffffff',
              color: activeSubtab === 'QUEUE' ? '#1d4ed8' : '#64748b',
              cursor: 'pointer',
            }}
          >
            <Clock size={15} />
            <span>Verification Queue</span>
            {verifications.length > 0 && (
              <span
                style={{
                  backgroundColor: '#2563eb',
                  color: '#ffffff',
                  borderRadius: '999px',
                  padding: '1px 6px',
                  fontSize: '10px',
                  fontWeight: 800,
                }}
              >
                {verifications.length}
              </span>
            )}
          </button>

          <button
            onClick={() => setActiveSubtab('CATALOGUE')}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '6px',
              padding: '8px 16px',
              borderRadius: '8px',
              fontSize: '13px',
              fontWeight: 700,
              border: activeSubtab === 'CATALOGUE' ? '1px solid #2563eb' : '1px solid #e2e8f0',
              backgroundColor: activeSubtab === 'CATALOGUE' ? '#eff6ff' : '#ffffff',
              color: activeSubtab === 'CATALOGUE' ? '#1d4ed8' : '#64748b',
              cursor: 'pointer',
            }}
          >
            <Award size={15} />
            <span>Statutory Catalogue ({types.length})</span>
          </button>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          <button
            onClick={() => void loadData(true)}
            disabled={refreshing}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '6px',
              padding: '8px 12px',
              borderRadius: '8px',
              border: '1px solid #e2e8f0',
              backgroundColor: '#ffffff',
              color: '#334155',
              fontSize: '13px',
              fontWeight: 600,
              cursor: refreshing ? 'not-allowed' : 'pointer',
            }}
          >
            <RefreshCw size={14} style={{ animation: refreshing ? 'spin 1s linear infinite' : 'none' }} />
            <span>Refresh</span>
          </button>
        </div>
      </div>

      {/* SUBTAB 1: COMPLIANCE MATRIX */}
      {activeSubtab === 'MATRIX' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
          {/* Filters Bar */}
          <div
            style={{
              ...PANEL,
              padding: '14px 18px',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: '12px',
              flexWrap: 'wrap',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flex: 1, minWidth: '240px' }}>
              <Search size={16} color="#94a3b8" />
              <input
                aria-label="Search employee or credential"
                placeholder="Search staff name, code, designation, licence number…"
                style={{ ...INPUT, height: '36px', maxWidth: '380px' }}
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
              />
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
              <select
                aria-label="Filter by department"
                style={{ ...INPUT, height: '36px', width: 'auto', minWidth: '180px' }}
                value={selectedDept}
                onChange={(e) => setSelectedDept(e.target.value)}
              >
                <option value="">All Departments ({matrix?.rows.length || 0})</option>
                {departmentsList.map((d) => (
                  <option key={d.code} value={d.code}>
                    {d.name}
                  </option>
                ))}
              </select>

              <select
                aria-label="Filter by compliance status"
                style={{ ...INPUT, height: '36px', width: 'auto', minWidth: '160px' }}
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value as typeof statusFilter)}
              >
                <option value="ALL">All Compliance Levels</option>
                <option value="COMPLIANT">Fully Compliant</option>
                <option value="EXPIRING_SOON">Expiring Soon (30d)</option>
                <option value="NON_COMPLIANT">Non-Compliant / Missing</option>
              </select>
            </div>
          </div>

          {/* Table */}
          <div style={{ ...PANEL, overflow: 'hidden' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '13px' }}>
              <thead>
                <tr style={{ backgroundColor: '#f8fafc', borderBottom: '1px solid #e2e8f0', textAlign: 'left', color: '#64748b' }}>
                  <th style={{ padding: '12px 18px', fontWeight: 700 }}>Employee</th>
                  <th style={{ padding: '12px 14px', fontWeight: 700 }}>Role & Dept</th>
                  <th style={{ padding: '12px 14px', fontWeight: 700 }}>Compliance Status</th>
                  <th style={{ padding: '12px 14px', fontWeight: 700 }}>Mandatory Licences</th>
                  <th style={{ padding: '12px 14px', fontWeight: 700 }}>Held Credentials</th>
                  <th style={{ padding: '12px 18px', textAlign: 'right', fontWeight: 700 }}>Action</th>
                </tr>
              </thead>
              <tbody>
                {filteredRows.length === 0 ? (
                  <tr>
                    <td colSpan={6} style={{ padding: '36px 0', textAlign: 'center' }}>
                      <HmsEmpty>No staff records match the selected compliance filters.</HmsEmpty>
                    </td>
                  </tr>
                ) : (
                  filteredRows.map((row) => {
                    const comp = row.compliance;
                    const tone: HmsTone = comp.status === 'COMPLIANT' ? 'green' : comp.status === 'EXPIRING_SOON' ? 'amber' : 'red';
                    return (
                      <tr
                        key={row.workerId}
                        style={{ borderBottom: '1px solid #f1f5f9', transition: 'background-color 0.1s ease' }}
                        onMouseEnter={(e) => (e.currentTarget.style.backgroundColor = '#fafafa')}
                        onMouseLeave={(e) => (e.currentTarget.style.backgroundColor = 'transparent')}
                      >
                        <td style={{ padding: '12px 18px' }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                            <div
                              style={{
                                width: '32px',
                                height: '32px',
                                borderRadius: '8px',
                                backgroundColor: '#eff6ff',
                                color: '#1d4ed8',
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'center',
                                fontWeight: 700,
                                fontSize: '12px',
                              }}
                            >
                              {initialsOf(row.workerName)}
                            </div>
                            <div>
                              <div style={{ fontWeight: 600, color: '#0f172a' }}>{row.workerName}</div>
                              <div style={{ fontSize: '11px', color: '#64748b' }}>{row.workerCode}</div>
                            </div>
                          </div>
                        </td>

                        <td style={{ padding: '12px 14px' }}>
                          <div style={{ fontWeight: 500, color: '#1e293b' }}>{row.roleLabel || row.role}</div>
                          <div style={{ fontSize: '11px', color: '#64748b' }}>{row.department}</div>
                        </td>

                        <td style={{ padding: '12px 14px' }}>
                          <HmsBadge tone={tone} dot>
                            {comp.status === 'COMPLIANT'
                              ? 'COMPLIANT'
                              : comp.status === 'EXPIRING_SOON'
                              ? 'EXPIRING SOON'
                              : 'NON-COMPLIANT'}
                          </HmsBadge>
                        </td>

                        <td style={{ padding: '12px 14px' }}>
                          {comp.totalRequired === 0 ? (
                            <span style={{ color: '#94a3b8', fontSize: '12px' }}>No mandatory role licence</span>
                          ) : (
                            <div>
                              <div style={{ fontWeight: 600, color: comp.missingCount > 0 ? '#dc2626' : '#15803d' }}>
                                {comp.activeCount} / {comp.totalRequired} Met
                              </div>
                              {comp.missingTypes.length > 0 && (
                                <div style={{ fontSize: '11px', color: '#dc2626' }}>
                                  Missing: {comp.missingTypes.map((m) => m.name).join(', ')}
                                </div>
                              )}
                              {comp.expiringTypes.length > 0 && (
                                <div style={{ fontSize: '11px', color: '#d97706' }}>
                                  Expiring: {comp.expiringTypes.map((e) => `${e.name} (${e.daysLeft}d)`).join(', ')}
                                </div>
                              )}
                            </div>
                          )}
                        </td>

                        <td style={{ padding: '12px 14px' }}>
                          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px' }}>
                            {row.credentials.length === 0 ? (
                              <span style={{ color: '#94a3b8', fontSize: '12px' }}>None recorded</span>
                            ) : (
                              row.credentials.map((c) => {
                                const meta = CREDENTIAL_STATUS_META[c.status] || CREDENTIAL_STATUS_META.VALID;
                                return (
                                  <span
                                    key={c.id}
                                    style={{
                                      backgroundColor: meta.bg,
                                      color: meta.color,
                                      border: `1px solid ${meta.border}`,
                                      borderRadius: '6px',
                                      padding: '2px 6px',
                                      fontSize: '11px',
                                      fontWeight: 600,
                                      whiteSpace: 'nowrap',
                                    }}
                                    title={`${c.typeName}: ${c.number} (${meta.label})`}
                                  >
                                    {c.typeCode || c.kind}: {c.number}
                                  </span>
                                );
                              })
                            )}
                          </div>
                        </td>

                        <td style={{ padding: '12px 18px', textAlign: 'right' }}>
                          <HmsButton size="sm" onClick={() => setSelectedWorker(row)}>
                            Inspect &amp; Manage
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
      )}

      {/* SUBTAB 2: VERIFICATION QUEUE */}
      {activeSubtab === 'QUEUE' && (
        <div style={{ ...PANEL, padding: '20px' }}>
          <HmsSection
            title="Pending Statutory Verifications"
          >
            {verifications.length === 0 ? (
              <div style={{ padding: '36px 0', textAlign: 'center' }}>
                <CheckCircle size={36} color="#16a34a" style={{ margin: '0 auto 10px' }} />
                <div style={{ fontSize: '15px', fontWeight: 600, color: '#0f172a' }}>Verification queue is clear</div>
                <div style={{ fontSize: '13px', color: '#64748b', marginTop: '4px' }}>
                  All uploaded certificates and council registrations have been verified.
                </div>
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '12px', marginTop: '14px' }}>
                {verifications.map((cred) => (
                  <div
                    key={cred.id}
                    style={{
                      border: '1px solid #e2e8f0',
                      borderRadius: '10px',
                      padding: '16px 18px',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      flexWrap: 'wrap',
                      gap: '16px',
                      backgroundColor: '#f8fafc',
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'flex-start', gap: '14px' }}>
                      <div
                        style={{
                          width: '40px',
                          height: '40px',
                          borderRadius: '10px',
                          backgroundColor: '#eff6ff',
                          color: '#2563eb',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          flexShrink: 0,
                        }}
                      >
                        <Award size={20} />
                      </div>
                      <div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                          <span style={{ fontWeight: 700, fontSize: '14px', color: '#0f172a' }}>{cred.typeName}</span>
                          <HmsBadge tone="blue">PENDING VERIFICATION</HmsBadge>
                        </div>
                        <div style={{ fontSize: '13px', color: '#334155', marginTop: '3px' }}>
                          <strong>{cred.workerName}</strong> ({cred.workerCode}) · {cred.department}
                        </div>
                        <div style={{ fontSize: '12px', color: '#64748b', marginTop: '4px', display: 'flex', gap: '16px', flexWrap: 'wrap' }}>
                          <span><strong>Licence No:</strong> {cred.number}</span>
                          <span><strong>Authority:</strong> {cred.issuingAuthority || '—'}</span>
                          <span><strong>Valid Till:</strong> {formatDate(cred.expiresOn)}</span>
                          {cred.issuedDate && <span><strong>Issued:</strong> {formatDate(cred.issuedDate)}</span>}
                        </div>
                        {cred.verificationNote && (
                          <div style={{ fontSize: '12px', color: '#475569', marginTop: '4px', fontStyle: 'italic' }}>
                            Note: {cred.verificationNote}
                          </div>
                        )}
                      </div>
                    </div>

                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                      {cred.documentRef && (
                        <a
                          href={cred.documentRef}
                          target="_blank"
                          rel="noopener noreferrer"
                          style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '4px',
                            padding: '6px 12px',
                            borderRadius: '6px',
                            border: '1px solid #cbd5e1',
                            backgroundColor: '#ffffff',
                            color: '#334155',
                            fontSize: '12px',
                            fontWeight: 600,
                            textDecoration: 'none',
                          }}
                        >
                          <FileText size={14} />
                          <span>View Proof</span>
                        </a>
                      )}
                      <HmsButton
                        size="sm"
                        variant="primary"
                        onClick={() => {
                          setDecisionItem({ cred, approve: true });
                          setDecisionNote('');
                          setDecisionError(null);
                        }}
                      >
                        Verify &amp; Approve
                      </HmsButton>
                      <HmsButton
                        size="sm"
                        onClick={() => {
                          setDecisionItem({ cred, approve: false });
                          setDecisionNote('');
                          setDecisionError(null);
                        }}
                      >
                        Reject
                      </HmsButton>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </HmsSection>
        </div>
      )}

      {/* SUBTAB 3: STATUTORY CATALOGUE */}
      {activeSubtab === 'CATALOGUE' && (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(320px, 1fr))', gap: '16px' }}>
          {types.map((t) => (
            <div
              key={t.id}
              style={{
                ...PANEL,
                padding: '18px 20px',
                display: 'flex',
                flexDirection: 'column',
                justifyContent: 'space-between',
                gap: '12px',
              }}
            >
              <div>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '6px' }}>
                  <HmsBadge tone="blue">{t.categoryLabel || t.category}</HmsBadge>
                  <span style={{ fontSize: '11px', fontWeight: 700, color: '#64748b' }}>{t.validityYears} Yr Validity</span>
                </div>
                <h4 style={{ margin: '0 0 6px 0', fontSize: '15px', fontWeight: 700, color: '#0f172a' }}>{t.name}</h4>
                <p style={{ margin: 0, fontSize: '12px', color: '#64748b', lineHeight: 1.5 }}>{t.description}</p>
              </div>

              <div style={{ borderTop: '1px solid #f1f5f9', paddingTop: '10px', fontSize: '12px' }}>
                <div style={{ color: '#475569', marginBottom: '4px' }}>
                  <strong>Default Authority:</strong> {t.issuingBodyDefault}
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap', marginTop: '6px' }}>
                  <strong style={{ color: '#475569' }}>Mandatory For:</strong>
                  {t.mandatoryRoles.length === 0 ? (
                    <span style={{ color: '#94a3b8' }}>Advisory / General</span>
                  ) : (
                    t.mandatoryRoles.map((r) => (
                      <span
                        key={r}
                        style={{
                          backgroundColor: '#f1f5f9',
                          color: '#334155',
                          borderRadius: '4px',
                          padding: '1px 6px',
                          fontSize: '11px',
                          fontWeight: 600,
                        }}
                      >
                        {r}
                      </span>
                    ))
                  )}
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {dialogs}
    </div>
  );
};
