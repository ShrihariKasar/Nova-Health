// Batch A Task 7 (security, user decision 19 Dec 2026): finance and payroll logins (Payroll Officer, CFO, Finance
// Controller) reach salaries, so the Hospital Admin who creates them never sees their temporary password. The HR Admin
// (or a Super Admin) issues it here and hands it over privately.
import React, { useCallback, useEffect, useState } from 'react';
import { Copy } from 'lucide-react';
import { HmsButton, HmsModal, HmsNotice, HmsRow, HmsSection } from '../../components/hms';
import { hrService, serverMessage } from '../../services/hrService';
import type { FinanceLogin } from '../../services/hrService';

export const FinanceLoginsPanel: React.FC = () => {
  const [rows, setRows] = useState<FinanceLogin[] | null>(null);
  const [error, setError] = useState('');
  const [busyId, setBusyId] = useState('');
  const [issued, setIssued] = useState<{ login: FinanceLogin; password: string } | null>(null);

  const load = useCallback(() => {
    hrService.financeLogins().then(setRows).catch((e) => setError(serverMessage(e, 'Could not load finance logins.')));
  }, []);
  useEffect(load, [load]);

  const issue = async (login: FinanceLogin) => {
    setBusyId(login.id);
    setError('');
    try {
      const password = await hrService.issueFinancePassword(login.id);
      setIssued({ login, password });
    } catch (e) {
      setError(serverMessage(e, 'The password could not be issued.'));
    } finally {
      setBusyId('');
    }
  };

  if (rows !== null && rows.length === 0 && !error) return null;   // nothing waiting: keep the home page quiet
  return (
    <HmsSection title="Finance logins waiting for a password">
      {error && <HmsNotice tone="red">{error}</HmsNotice>}
      <HmsNotice tone="blue">These logins can reach payroll or salaries, so the Hospital Admin who created them does not see the password. Issue it here and give it to the person privately.</HmsNotice>
      {(rows || []).map((r, i) => (
        <HmsRow key={r.id} label={r.name} hint={`${r.roleLabel} · ${r.email}`} last={i === (rows || []).length - 1}
          value={<HmsButton size="sm" variant="primary" disabled={busyId === r.id} onClick={() => void issue(r)}>
            {busyId === r.id ? 'Issuing…' : 'Issue temporary password'}
          </HmsButton>} />
      ))}
      {issued && (
        <HmsModal title={`Temporary password · ${issued.login.name}`} onClose={() => { setIssued(null); load(); }}
          description="Shown only now. Give it to the person directly; they must change it at their first sign-in."
          footer={<HmsButton variant="primary" onClick={() => { setIssued(null); load(); }}>Done</HmsButton>}>
          <HmsRow label="Sign in with" value={issued.login.email} />
          <HmsRow label="Temporary password" last value={
            <span style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
              <code style={{ fontSize: '15px', fontWeight: 700 }}>{issued.password}</code>
              <HmsButton size="sm" icon={Copy} aria-label="Copy password" title="Copy" onClick={() => void navigator.clipboard?.writeText(issued.password)} />
            </span>} />
        </HmsModal>
      )}
    </HmsSection>
  );
};
