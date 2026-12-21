import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  Award,
  Calendar,
  CheckCircle,
  Clock,
  Download,
  ExternalLink,
  FileCheck,
  FileText,
  Info,
  Plus,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Upload,
  X
} from 'lucide-react';
import {
  CREDENTIAL_CATEGORY_LABELS,
  CREDENTIAL_STATUS_META,
  hrService,
  serverMessage,
  type CredentialType,
  type MyCredentialsSummary,
  type StaffCredential
} from '../../services/hrService';

interface CredentialsSelfServicePanelProps {
  onShowToast: (message: string) => void;
}

const formatDate = (s?: string | null) => {
  if (!s) return '—';
  try {
    return new Date(s).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
  } catch {
    return s;
  }
};

export const CredentialsSelfServicePanel: React.FC<CredentialsSelfServicePanelProps> = ({ onShowToast }) => {
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [summary, setSummary] = useState<MyCredentialsSummary | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Submit modal state
  const [isSubmitModalOpen, setIsSubmitModalOpen] = useState(false);
  const [selectedTypeCode, setSelectedTypeCode] = useState<string>('');
  const [licenseNumber, setLicenseNumber] = useState<string>('');
  const [issuingAuthority, setIssuingAuthority] = useState<string>('');
  const [issuedDate, setIssuedDate] = useState<string>('');
  const [expiresOn, setExpiresOn] = useState<string>('');
  const [notes, setNotes] = useState<string>('');
  const [file, setFile] = useState<File | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  const fetchCredentials = useCallback(async (isRefresh = false) => {
    if (isRefresh) setRefreshing(true);
    else setLoading(true);
    setError(null);
    try {
      const data = await hrService.myCredentials();
      setSummary(data);
    } catch (err) {
      setError(serverMessage(err, 'Failed to load your credentials and statutory compliance status.'));
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    void fetchCredentials();
  }, [fetchCredentials]);

  const handleOpenSubmit = () => {
    const firstType = summary?.availableTypes?.[0];
    setSelectedTypeCode(firstType?.code || '');
    setLicenseNumber('');
    setIssuingAuthority(firstType?.issuingBodyDefault || '');
    setIssuedDate('');
    setExpiresOn('');
    setNotes('');
    setFile(null);
    setSubmitError(null);
    setIsSubmitModalOpen(true);
  };

  const handleTypeChange = (code: string) => {
    setSelectedTypeCode(code);
    const found = summary?.availableTypes?.find((t) => t.code === code);
    if (found?.issuingBodyDefault) {
      setIssuingAuthority(found.issuingBodyDefault);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedTypeCode) {
      setSubmitError('Please select a credential type.');
      return;
    }
    if (!licenseNumber.trim()) {
      setSubmitError('Please enter your registration or licence number.');
      return;
    }

    const typeMeta = summary?.availableTypes?.find((t) => t.code === selectedTypeCode);
    if (typeMeta?.requiresDocument && !file) {
      setSubmitError('Document proof (certificate scan or PDF) is mandatory for this credential type.');
      return;
    }

    setSubmitting(true);
    setSubmitError(null);
    try {
      const form = new FormData();
      form.append('typeCode', selectedTypeCode);
      form.append('number', licenseNumber.trim());
      if (issuingAuthority.trim()) form.append('issuingAuthority', issuingAuthority.trim());
      if (issuedDate) form.append('issuedDate', issuedDate);
      if (expiresOn) form.append('expiresOn', expiresOn);
      if (notes.trim()) form.append('note', notes.trim());
      if (file) form.append('document', file);

      await hrService.submitMyCredential(form);
      onShowToast('Credential submitted successfully! Pending HR verification.');
      setIsSubmitModalOpen(false);
      await fetchCredentials(true);
    } catch (err) {
      setSubmitError(serverMessage(err, 'Failed to submit credential renewal.'));
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) {
    return (
      <div style={{ padding: '60px 0', textAlign: 'center', color: '#64748b' }}>
        <RefreshCw size={30} style={{ margin: '0 auto 12px', animation: 'spin 1s linear infinite' }} />
        <div style={{ fontSize: '14px', fontWeight: 500 }}>Loading your statutory credentials &amp; compliance status…</div>
      </div>
    );
  }

  if (error && !summary) {
    return (
      <div
        style={{
          padding: '20px',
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
          onClick={() => void fetchCredentials()}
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

  const comp = summary?.compliance;
  const isCompliant = comp?.status === 'COMPLIANT';
  const isExpiring = comp?.status === 'EXPIRING_SOON';
  const isNonCompliant = comp?.status === 'NON_COMPLIANT';

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '24px' }}>
      {/* Compliance Overview Banner */}
      <div
        style={{
          backgroundColor: isCompliant ? '#f0fdf4' : isExpiring ? '#fffbeb' : '#fef2f2',
          border: `1px solid ${isCompliant ? '#bbf7d0' : isExpiring ? '#fde68a' : '#fecaca'}`,
          borderRadius: '16px',
          padding: '24px 28px',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '20px',
          flexWrap: 'wrap',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'flex-start', gap: '16px' }}>
          <div
            style={{
              width: '48px',
              height: '48px',
              borderRadius: '12px',
              backgroundColor: '#ffffff',
              border: `1px solid ${isCompliant ? '#86efac' : isExpiring ? '#fcd34d' : '#fca5a5'}`,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              color: isCompliant ? '#16a34a' : isExpiring ? '#d97706' : '#dc2626',
              flexShrink: 0,
            }}
          >
            {isCompliant ? <ShieldCheck size={28} /> : isExpiring ? <Clock size={28} /> : <ShieldAlert size={28} />}
          </div>
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
              <h3 style={{ margin: 0, fontSize: '18px', fontWeight: 700, color: '#0f172a' }}>
                {isCompliant
                  ? 'Mandatory Compliance Status: Fully Compliant'
                  : isExpiring
                  ? 'Licence Expiry Notice: Renewal Required Soon'
                  : 'Statutory Action Required: Non-Compliant'}
              </h3>
              <span
                style={{
                  backgroundColor: '#ffffff',
                  color: isCompliant ? '#16a34a' : isExpiring ? '#d97706' : '#dc2626',
                  border: `1px solid ${isCompliant ? '#bbf7d0' : isExpiring ? '#fde68a' : '#fecaca'}`,
                  borderRadius: '6px',
                  padding: '2px 8px',
                  fontSize: '11px',
                  fontWeight: 700,
                }}
              >
                {comp?.activeCount} / {comp?.totalRequired} Required Met
              </span>
            </div>

            <p style={{ margin: '6px 0 0 0', fontSize: '13px', color: '#475569', lineHeight: 1.5 }}>
              {isCompliant &&
                'All required professional council registrations and hospital statutory safety certifications are verified and active.'}
              {isExpiring &&
                `You have ${comp?.expiringCount} statutory licence(s) expiring within the next 30 days. Please submit renewal documents before validity lapses.`}
              {isNonCompliant &&
                `Your clinical profile is missing mandatory council registration or hospital statutory certifications. Please upload your valid certificates below.`}
            </p>

            {/* List missing or expiring */}
            {comp && comp.missingTypes.length > 0 && (
              <div style={{ marginTop: '10px', display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                <span style={{ fontSize: '12px', fontWeight: 700, color: '#b91c1c' }}>Missing Mandate:</span>
                {comp.missingTypes.map((m) => (
                  <span
                    key={m.code}
                    style={{
                      backgroundColor: '#ffffff',
                      color: '#dc2626',
                      border: '1px solid #fca5a5',
                      borderRadius: '4px',
                      padding: '2px 8px',
                      fontSize: '11px',
                      fontWeight: 600,
                    }}
                  >
                    {m.name}
                  </span>
                ))}
              </div>
            )}

            {comp && comp.expiringTypes.length > 0 && (
              <div style={{ marginTop: '10px', display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                <span style={{ fontSize: '12px', fontWeight: 700, color: '#b45309' }}>Expiring Soon:</span>
                {comp.expiringTypes.map((e) => (
                  <span
                    key={e.code}
                    style={{
                      backgroundColor: '#ffffff',
                      color: '#d97706',
                      border: '1px solid #fde68a',
                      borderRadius: '4px',
                      padding: '2px 8px',
                      fontSize: '11px',
                      fontWeight: 600,
                    }}
                  >
                    {e.name} ({e.daysLeft} days remaining)
                  </span>
                ))}
              </div>
            )}
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
          <button
            onClick={() => void fetchCredentials(true)}
            disabled={refreshing}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '6px',
              padding: '9px 14px',
              backgroundColor: '#ffffff',
              border: '1px solid #cbd5e1',
              borderRadius: '8px',
              fontSize: '13px',
              fontWeight: 600,
              color: '#334155',
              cursor: refreshing ? 'not-allowed' : 'pointer',
            }}
          >
            <RefreshCw size={14} style={{ animation: refreshing ? 'spin 1s linear infinite' : 'none' }} />
            <span>Refresh</span>
          </button>

          <button
            onClick={handleOpenSubmit}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '6px',
              padding: '9px 18px',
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
            <span>Submit Licence / Renewal</span>
          </button>
        </div>
      </div>

      {/* Recorded Credentials Grid */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <h3 style={{ fontSize: '16px', fontWeight: 700, color: '#0f172a', margin: 0 }}>
            Your Licences &amp; Regulatory Certificates
          </h3>
          <span style={{ fontSize: '13px', color: '#64748b' }}>
            {summary?.credentials.length || 0} credential records
          </span>
        </div>

        {summary?.credentials.length === 0 ? (
          <div
            style={{
              padding: '48px 24px',
              textAlign: 'center',
              backgroundColor: '#ffffff',
              border: '1px solid #e2e8f0',
              borderRadius: '12px',
              color: '#64748b',
            }}
          >
            <Award size={36} color="#94a3b8" style={{ margin: '0 auto 12px' }} />
            <div style={{ fontSize: '15px', fontWeight: 600, color: '#1e293b' }}>
              No Credentials or Licences Logged
            </div>
            <div style={{ fontSize: '13px', color: '#64748b', marginTop: '4px', maxWidth: '400px', margin: '4px auto 16px' }}>
              Upload your state council registration, life support certification, or safety badge to keep your hospital profile compliant.
            </div>
            <button
              onClick={handleOpenSubmit}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '6px',
                padding: '8px 16px',
                backgroundColor: '#2563eb',
                border: 'none',
                borderRadius: '8px',
                fontSize: '13px',
                fontWeight: 600,
                color: '#ffffff',
                cursor: 'pointer',
              }}
            >
              <Plus size={15} />
              <span>Submit Certificate</span>
            </button>
          </div>
        ) : (
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(360px, 1fr))', gap: '16px' }}>
            {summary?.credentials.map((c) => {
              const meta = CREDENTIAL_STATUS_META[c.status] || CREDENTIAL_STATUS_META.VALID;
              return (
                <div
                  key={c.id}
                  style={{
                    backgroundColor: '#ffffff',
                    border: `1px solid ${meta.border}`,
                    borderRadius: '12px',
                    padding: '18px 20px',
                    display: 'flex',
                    flexDirection: 'column',
                    justifyContent: 'space-between',
                    gap: '14px',
                    boxShadow: '0 1px 3px rgba(0, 0, 0, 0.04)',
                  }}
                >
                  <div>
                    <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: '8px', marginBottom: '8px' }}>
                      <span
                        style={{
                          backgroundColor: meta.bg,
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
                      {c.daysToExpiry !== null && c.daysToExpiry > 0 && c.daysToExpiry <= 30 && (
                        <span style={{ fontSize: '11px', fontWeight: 700, color: '#d97706' }}>
                          {c.daysToExpiry}d left
                        </span>
                      )}
                    </div>

                    <h4 style={{ margin: '0 0 4px 0', fontSize: '15px', fontWeight: 700, color: '#0f172a' }}>
                      {c.typeName}
                    </h4>
                    <div style={{ fontSize: '12px', color: '#64748b' }}>
                      {CREDENTIAL_CATEGORY_LABELS[c.category as keyof typeof CREDENTIAL_CATEGORY_LABELS] || c.category}
                    </div>

                    <div style={{ marginTop: '14px', display: 'flex', flexDirection: 'column', gap: '6px', fontSize: '12px' }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', color: '#334155' }}>
                        <span style={{ color: '#64748b' }}>Licence / Reg No:</span>
                        <strong style={{ fontFamily: 'monospace' }}>{c.number}</strong>
                      </div>
                      <div style={{ display: 'flex', justifyContent: 'space-between', color: '#334155' }}>
                        <span style={{ color: '#64748b' }}>Issuing Authority:</span>
                        <span>{c.issuingAuthority || '—'}</span>
                      </div>
                      <div style={{ display: 'flex', justifyContent: 'space-between', color: '#334155' }}>
                        <span style={{ color: '#64748b' }}>Valid Till:</span>
                        <span style={{ fontWeight: 600, color: c.daysToExpiry !== null && c.daysToExpiry <= 30 ? '#dc2626' : '#0f172a' }}>
                          {formatDate(c.expiresOn)}
                        </span>
                      </div>
                      {c.issuedDate && (
                        <div style={{ display: 'flex', justifyContent: 'space-between', color: '#334155' }}>
                          <span style={{ color: '#64748b' }}>Issued Date:</span>
                          <span>{formatDate(c.issuedDate)}</span>
                        </div>
                      )}
                    </div>

                    {c.verificationNote && (
                      <div
                        style={{
                          marginTop: '10px',
                          padding: '8px 10px',
                          backgroundColor: '#f8fafc',
                          borderRadius: '6px',
                          fontSize: '11px',
                          color: '#475569',
                          fontStyle: 'italic',
                        }}
                      >
                        Verification note: {c.verificationNote}
                      </div>
                    )}
                  </div>

                  <div style={{ borderTop: '1px solid #f1f5f9', paddingTop: '10px', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                    <div style={{ fontSize: '11px', color: '#64748b' }}>
                      {c.verifiedAt ? `Verified ${formatDate(c.verifiedAt)}` : 'Submitted for verification'}
                    </div>

                    {c.documentRef && (
                      <a
                        href={c.documentRef}
                        target="_blank"
                        rel="noopener noreferrer"
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '4px',
                          fontSize: '12px',
                          fontWeight: 600,
                          color: '#2563eb',
                          textDecoration: 'none',
                        }}
                      >
                        <ExternalLink size={13} />
                        <span>View Proof</span>
                      </a>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* SUBMIT RENEWAL MODAL */}
      {isSubmitModalOpen && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            backgroundColor: 'rgba(15, 23, 42, 0.5)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            zIndex: 1000,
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
            <div
              style={{
                padding: '20px 24px',
                borderBottom: '1px solid #e2e8f0',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
              }}
            >
              <div>
                <h3 style={{ margin: 0, fontSize: '17px', fontWeight: 700, color: '#0f172a' }}>
                  Submit Licence / Credential Renewal
                </h3>
                <div style={{ fontSize: '12px', color: '#64748b', marginTop: '2px' }}>
                  Uploaded certificates are routed to HR Administration for verification.
                </div>
              </div>
              <button
                onClick={() => setIsSubmitModalOpen(false)}
                disabled={submitting}
                style={{
                  background: 'transparent',
                  border: 'none',
                  color: '#94a3b8',
                  cursor: 'pointer',
                  padding: '4px',
                }}
              >
                <X size={20} />
              </button>
            </div>

            <form onSubmit={handleSubmit} style={{ padding: '24px', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '16px' }}>
              <div>
                <label style={{ display: 'block', fontSize: '13px', fontWeight: 600, color: '#334155', marginBottom: '6px' }}>
                  Credential / Registration Type *
                </label>
                <select
                  style={{
                    width: '100%',
                    height: '40px',
                    padding: '0 12px',
                    borderRadius: '8px',
                    border: '1px solid #cbd5e1',
                    fontSize: '13px',
                    backgroundColor: '#ffffff',
                  }}
                  value={selectedTypeCode}
                  onChange={(e) => handleTypeChange(e.target.value)}
                  disabled={submitting}
                >
                  {summary?.availableTypes?.map((t) => (
                    <option key={t.code} value={t.code}>
                      {t.name} ({CREDENTIAL_CATEGORY_LABELS[t.category as keyof typeof CREDENTIAL_CATEGORY_LABELS] || t.category})
                    </option>
                  ))}
                </select>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: '14px' }}>
                <div>
                  <label style={{ display: 'block', fontSize: '13px', fontWeight: 600, color: '#334155', marginBottom: '6px' }}>
                    Licence / Registration Number *
                  </label>
                  <input
                    style={{
                      width: '100%',
                      height: '40px',
                      padding: '0 12px',
                      borderRadius: '8px',
                      border: '1px solid #cbd5e1',
                      fontSize: '13px',
                      boxSizing: 'border-box',
                    }}
                    placeholder="e.g. MCI-2021-88419"
                    value={licenseNumber}
                    onChange={(e) => setLicenseNumber(e.target.value)}
                    disabled={submitting}
                  />
                </div>

                <div>
                  <label style={{ display: 'block', fontSize: '13px', fontWeight: 600, color: '#334155', marginBottom: '6px' }}>
                    Issuing Authority / Council
                  </label>
                  <input
                    style={{
                      width: '100%',
                      height: '40px',
                      padding: '0 12px',
                      borderRadius: '8px',
                      border: '1px solid #cbd5e1',
                      fontSize: '13px',
                      boxSizing: 'border-box',
                    }}
                    placeholder="e.g. State Medical Council"
                    value={issuingAuthority}
                    onChange={(e) => setIssuingAuthority(e.target.value)}
                    disabled={submitting}
                  />
                </div>

                <div>
                  <label style={{ display: 'block', fontSize: '13px', fontWeight: 600, color: '#334155', marginBottom: '6px' }}>
                    Issued Date
                  </label>
                  <input
                    type="date"
                    style={{
                      width: '100%',
                      height: '40px',
                      padding: '0 12px',
                      borderRadius: '8px',
                      border: '1px solid #cbd5e1',
                      fontSize: '13px',
                      boxSizing: 'border-box',
                    }}
                    value={issuedDate}
                    onChange={(e) => setIssuedDate(e.target.value)}
                    disabled={submitting}
                  />
                </div>

                <div>
                  <label style={{ display: 'block', fontSize: '13px', fontWeight: 600, color: '#334155', marginBottom: '6px' }}>
                    Valid Till / Expiry Date
                  </label>
                  <input
                    type="date"
                    style={{
                      width: '100%',
                      height: '40px',
                      padding: '0 12px',
                      borderRadius: '8px',
                      border: '1px solid #cbd5e1',
                      fontSize: '13px',
                      boxSizing: 'border-box',
                    }}
                    value={expiresOn}
                    onChange={(e) => setExpiresOn(e.target.value)}
                    disabled={submitting}
                  />
                </div>
              </div>

              <div>
                <label style={{ display: 'block', fontSize: '13px', fontWeight: 600, color: '#334155', marginBottom: '6px' }}>
                  Certificate / Proof Document (PDF or Scan) *
                </label>
                <input
                  type="file"
                  accept=".pdf,.jpg,.jpeg,.png"
                  style={{
                    width: '100%',
                    padding: '8px 12px',
                    borderRadius: '8px',
                    border: '1px solid #cbd5e1',
                    fontSize: '13px',
                    boxSizing: 'border-box',
                  }}
                  onChange={(e) => setFile(e.target.files?.[0] || null)}
                  disabled={submitting}
                />
                <div style={{ fontSize: '11px', color: '#64748b', marginTop: '4px' }}>
                  Upload a clear copy of your official registration certificate or renewed licence.
                </div>
              </div>

              <div>
                <label style={{ display: 'block', fontSize: '13px', fontWeight: 600, color: '#334155', marginBottom: '6px' }}>
                  Notes / Renewal Remarks
                </label>
                <textarea
                  style={{
                    width: '100%',
                    minHeight: '64px',
                    padding: '8px 12px',
                    borderRadius: '8px',
                    border: '1px solid #cbd5e1',
                    fontSize: '13px',
                    boxSizing: 'border-box',
                    resize: 'vertical',
                  }}
                  placeholder="Optional remarks regarding receipt, provisional renewal, etc."
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  disabled={submitting}
                />
              </div>

              {submitError && (
                <div style={{ color: '#dc2626', fontSize: '13px' }}>
                  {submitError}
                </div>
              )}

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px', marginTop: '8px' }}>
                <button
                  type="button"
                  onClick={() => setIsSubmitModalOpen(false)}
                  disabled={submitting}
                  style={{
                    padding: '9px 16px',
                    backgroundColor: '#ffffff',
                    border: '1px solid #cbd5e1',
                    borderRadius: '8px',
                    fontSize: '13px',
                    fontWeight: 600,
                    color: '#334155',
                    cursor: 'pointer',
                  }}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  style={{
                    padding: '9px 20px',
                    backgroundColor: '#2563eb',
                    border: 'none',
                    borderRadius: '8px',
                    fontSize: '13px',
                    fontWeight: 600,
                    color: '#ffffff',
                    cursor: submitting ? 'not-allowed' : 'pointer',
                    boxShadow: '0 2px 4px rgba(37, 99, 235, 0.2)',
                  }}
                >
                  {submitting ? 'Submitting…' : 'Submit for Verification'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
