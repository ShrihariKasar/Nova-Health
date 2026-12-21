// The patient's own signed imaging reports (radiology plan phase 6). The hospital links a patient login to the
// patient record after checking identity in person; only signed reports appear and every view is logged.
import React, { useEffect, useState } from 'react';
import { Download, ScanLine } from 'lucide-react';
import { radiologyDelivery, serverMessage } from '../../services/radiologyService';
import type { MyReport } from '../../services/radiologyService';

export const MyImagingReports: React.FC = () => {
  const [rows, setRows] = useState<MyReport[] | null>(null);
  const [error, setError] = useState('');
  useEffect(() => { radiologyDelivery.myReports().then(setRows).catch((e) => { setRows([]); setError(serverMessage(e, '')); }); }, []);
  return (
    <div className="card" style={{ marginBottom: '1.5rem' }}>
      <h3 style={{ fontSize: '1.125rem', fontWeight: 700, marginBottom: '1rem', color: 'var(--secondary)', display: 'flex', gap: '8px', alignItems: 'center' }}>
        <ScanLine size={18} aria-hidden /> Imaging reports
      </h3>
      {rows === null ? <div style={{ color: 'var(--text-muted)' }}>Loading…</div>
        : rows.length === 0 ? (
          <div style={{ color: 'var(--text-muted)', fontSize: '0.875rem' }}>
            {error || 'No imaging report yet. If you had a scan, ask the Radiology front desk to link this login to your hospital record (bring a photo ID).'}
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
            {rows.map((r) => (
              <div key={r.id} style={{ border: '1px solid var(--border-color)', padding: '1rem', borderRadius: '8px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '1rem' }}>
                <div>
                  <strong>{r.study}</strong>
                  <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
                    {r.patient} · {r.accession} · signed {new Date(r.signedAt).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' })} by {r.signedBy}{r.addenda ? ` · ${r.addenda} addendum` : ''}
                  </div>
                </div>
                <button type="button" className="btn btn-secondary btn-sm" onClick={() => void radiologyDelivery.openMyReport(r.id).catch((e) => setError(serverMessage(e, 'The report could not be opened.')))}>
                  <Download size={14} /> Open PDF
                </button>
              </div>
            ))}
          </div>
        )}
    </div>
  );
};
