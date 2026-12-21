// Onboarding progress › Load your lists (client onboarding Phase 5b): medicines, lab tests and radiology studies from a CSV
// file (Excel: Save as CSV) or a starter list, with a preview of every row before anything is saved (server:
// onboarding/imports.py). Starter lists have no prices; prices stay the hospital's own and go through Billing.
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Download, ListPlus, Upload } from 'lucide-react';
import { HMS, HmsBadge, HmsButton, HmsModal, HmsNotice, PANEL, SECTION_LABEL } from '../../components/hms';
import api from '../../services/api';

interface Column { name: string; required: boolean; help: string }
interface Kind { kind: string; title: string; moduleOn: boolean; count: number; starterSize: number; columns: Column[]; locked?: boolean; byPharmacy?: boolean }
interface Row { line: number; code: string; name: string; action: 'NEW' | 'UPDATE' | 'UNCHANGED' | 'ERROR'; message: string }
interface Preview { kind: string; starter: boolean; summary: Record<Row['action'], number>; rows: Row[]; csv?: string; file?: string; units?: number }

const TONE: Record<Row['action'], 'green' | 'blue' | 'gray' | 'red'> = { NEW: 'green', UPDATE: 'blue', UNCHANGED: 'gray', ERROR: 'red' };
const errorOf = (e: unknown, fallback: string) => String((e as { response?: { data?: { error?: string } } })?.response?.data?.error || fallback);

/** `only`: show just these lists (e.g. the Pharmacy Admin's stock tab shows medicines and opening stock). */
export const ImportPanel: React.FC<{ onImported?: () => void; only?: string[]; title?: string }> = ({ onImported, only, title: heading }) => {
  const [kinds, setKinds] = useState<Kind[] | null>(null);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState('');
  const fileRef = useRef<HTMLInputElement>(null);
  const pickFor = useRef('');

  const load = useCallback(async () => {
    try {
      const all: Kind[] = (await api.get('/onboarding/import/')).data.kinds;
      setKinds(only ? all.filter((k) => only.includes(k.kind)) : all);
    } catch { setKinds([]); }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => { void load(); }, [load]);
  if (!kinds?.length) return null;

  const title = (k: string) => kinds.find((x) => x.kind === k)?.title || k;
  const template = async (k: Kind) => {
    try {
      const r = await api.get(`/onboarding/import/${k.kind.toLowerCase()}/template/`, { responseType: 'blob' });
      const url = URL.createObjectURL(r.data as Blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${k.kind.toLowerCase()}-template.csv`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (e) {
      setError(errorOf(e, 'The template could not be downloaded.'));
    }
  };
  const check = async (kind: string, body: { csv?: string; starter?: boolean }, file?: string) => {
    setBusy(true);
    setError('');
    setDone('');
    try {
      const d = (await api.post(`/onboarding/import/${kind.toLowerCase()}/`, { ...body, dryRun: true })).data;
      setPreview({ ...d, csv: body.csv, file });
    } catch (e) {
      setError(errorOf(e, 'The file could not be checked.'));
    } finally {
      setBusy(false);
    }
  };
  const chooseFile = (file?: File) => {
    if (!file) return;
    if (!/\.csv$/i.test(file.name)) { setError('Use a CSV file. In Excel: File › Save as › CSV (comma delimited).'); return; }
    const reader = new FileReader();
    reader.onload = () => void check(pickFor.current, { csv: String(reader.result) }, file.name);
    reader.readAsText(file);
  };
  const save = async () => {
    if (!preview) return;
    setBusy(true);
    setError('');
    try {
      const d = (await api.post(`/onboarding/import/${preview.kind.toLowerCase()}/`, preview.starter ? { starter: true, dryRun: false } : { csv: preview.csv, dryRun: false })).data;
      setDone(preview.kind === 'OPENING_STOCK' ? `Opening stock: ${d.summary.NEW} batches, ${d.units} units now in the Pharmacy Store.`
        : `${title(preview.kind)}: ${d.summary.NEW} added, ${d.summary.UPDATE} updated${d.summary.UNCHANGED ? `, ${d.summary.UNCHANGED} unchanged` : ''}.`);
      setPreview(null);
      await load();
      onImported?.();
    } catch (e) {
      setError(errorOf(e, 'Nothing was saved.'));
    } finally {
      setBusy(false);
    }
  };

  const sorted = preview ? [...preview.rows].sort((a, b) => Number(b.action === 'ERROR') - Number(a.action === 'ERROR') || a.line - b.line) : [];
  return (
    <section style={{ ...PANEL, overflow: 'hidden' }}>
      <div style={{ ...SECTION_LABEL, padding: '12px 16px', background: HMS.subtle, borderBottom: `1px solid ${HMS.border}` }}>{heading || 'Load your lists'}</div>
      <div style={{ padding: '10px 16px', fontSize: '13px', color: HMS.textSecondary }}>
        Bring in long lists at once: download the template, fill it in Excel, save as CSV and upload. Or start from a starter list and edit it.
        Every row is checked and shown before anything is saved. Starter lists have no prices: prices are your own and go through Billing.
      </div>
      {error && <div role="alert" style={{ padding: '0 16px 10px' }}><HmsNotice tone="red">{error}</HmsNotice></div>}
      {done && <div role="status" style={{ padding: '0 16px 10px' }}><HmsNotice tone="green">{done}</HmsNotice></div>}
      {kinds.map((k) => (
        <div key={k.kind} style={{ display: 'flex', alignItems: 'center', gap: '12px', flexWrap: 'wrap', padding: '12px 16px', borderTop: `1px solid ${HMS.divider}` }}>
          <div style={{ flex: 1, minWidth: '200px' }}>
            <div style={{ fontWeight: 600, fontSize: '14px' }}>{k.title}</div>
            <div style={{ fontSize: '12px', color: HMS.textSecondary }}>
              {k.kind === 'OPENING_STOCK' ? `${k.count} opening batches · only before go-live` : `${k.count} in your list`} · columns: {k.columns.map((c) => `${c.name}${c.required ? '*' : ''}`).join(', ')}
            </div>
          </div>
          {!k.moduleOn ? <HmsBadge tone="gray">NOT IN PLAN</HmsBadge>
            : k.locked ? <HmsBadge tone="gray">CLOSED AFTER GO-LIVE</HmsBadge>
              : k.byPharmacy ? <span style={{ fontSize: '12px', color: HMS.textSecondary }}>Entered by the pharmacy (Pharmacy Admin › Pharmacy stock)</span> : (
            <>
              <HmsButton size="sm" icon={Download} onClick={() => void template(k)}>Template</HmsButton>
              <HmsButton size="sm" icon={Upload} disabled={busy} onClick={() => { pickFor.current = k.kind; fileRef.current?.click(); }}>Upload CSV</HmsButton>
              {k.starterSize > 0 && <HmsButton size="sm" icon={ListPlus} disabled={busy} onClick={() => void check(k.kind, { starter: true })}>Starter list ({k.starterSize})</HmsButton>}
            </>
          )}
        </div>
      ))}
      <input ref={fileRef} type="file" accept=".csv,text/csv" hidden onChange={(e) => { chooseFile(e.target.files?.[0]); e.target.value = ''; }} />

      {preview && (
        <HmsModal title={`${title(preview.kind)}: ${preview.starter ? 'starter list' : preview.file || 'file'}`} onClose={() => setPreview(null)} busy={busy} width={860}
          footer={<>
            <HmsButton onClick={() => setPreview(null)} disabled={busy}>Cancel</HmsButton>
            <HmsButton variant="primary" onClick={() => void save()} disabled={busy || preview.summary.ERROR > 0 || preview.summary.NEW + preview.summary.UPDATE === 0}>
              {busy ? 'Saving…' : `Save ${preview.summary.NEW + preview.summary.UPDATE} row${preview.summary.NEW + preview.summary.UPDATE === 1 ? '' : 's'}`}
            </HmsButton>
          </>}>
          <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
            <HmsBadge tone="green">{`${preview.summary.NEW} NEW`}</HmsBadge>
            <HmsBadge tone="blue">{`${preview.summary.UPDATE} UPDATE`}</HmsBadge>
            <HmsBadge tone="gray">{`${preview.summary.UNCHANGED} UNCHANGED`}</HmsBadge>
            <HmsBadge tone={preview.summary.ERROR ? 'red' : 'gray'}>{`${preview.summary.ERROR} ERRORS`}</HmsBadge>
          </div>
          {preview.summary.ERROR > 0
            ? <HmsNotice tone="red">Fix the rows marked ERROR in your file and upload it again. Nothing is saved while any row has an error.</HmsNotice>
            : <HmsNotice tone="blue">Nothing is saved yet. Check the rows, then save.</HmsNotice>}
          <div style={{ maxHeight: '420px', overflowY: 'auto', border: `1px solid ${HMS.border}`, borderRadius: '8px' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '13px' }}>
              <thead>
                <tr style={{ background: HMS.subtle, textAlign: 'left', position: 'sticky', top: 0 }}>
                  {['Line', 'Code', 'Name', 'Result', 'Note'].map((h) => <th key={h} style={{ padding: '8px 10px', fontSize: '12px', color: HMS.textSecondary, borderBottom: `1px solid ${HMS.border}` }}>{h}</th>)}
                </tr>
              </thead>
              <tbody>
                {sorted.map((r) => (
                  <tr key={r.line} style={{ borderTop: `1px solid ${HMS.divider}`, background: r.action === 'ERROR' ? '#fef2f2' : undefined }}>
                    <td style={{ padding: '6px 10px', color: HMS.textMuted }}>{r.line}</td>
                    <td style={{ padding: '6px 10px', fontFamily: 'monospace' }}>{r.code || '—'}</td>
                    <td style={{ padding: '6px 10px' }}>{r.name || '—'}</td>
                    <td style={{ padding: '6px 10px' }}><HmsBadge tone={TONE[r.action]}>{r.action}</HmsBadge></td>
                    <td style={{ padding: '6px 10px', color: r.action === 'ERROR' ? '#b91c1c' : HMS.textSecondary }}>{r.message}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </HmsModal>
      )}
    </section>
  );
};

export default ImportPanel;
