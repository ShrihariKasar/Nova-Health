// The files on one record, with an Upload button (PDF, JPG or PNG). Shared: Radiology machines first, later studies,
// Lab result attachments and Accounts documents. The server checks the type, size and who may upload or read.
import React, { useEffect, useRef, useState } from 'react';
import { FileText, Upload } from 'lucide-react';
import { HmsBadge, HmsButton, HmsEmpty, HmsRow, HmsSection, INPUT } from '../hms';
import { fileService } from '../../services/fileService';
import type { StoredFile } from '../../services/fileService';
import { serverMessage } from '../../services/radiologyService';

const size = (n: number) => (n > 1024 * 1024 ? `${(n / (1024 * 1024)).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);
const when = (s: string) => new Date(s).toLocaleString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });

export const RecordFiles: React.FC<{
  ownerType: string; ownerId: string; kinds: [string, string][]; canUpload: boolean; maxMb?: number;
  notify?: (message: string, tone?: 'success' | 'error') => void;
}> = ({ ownerType, ownerId, kinds, canUpload, maxMb, notify }) => {
  const [files, setFiles] = useState<StoredFile[] | null>(null);
  const [kind, setKind] = useState(kinds[0]?.[0] || 'DOCUMENT');
  const [busy, setBusy] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const label = (k: string) => kinds.find(([c]) => c === k)?.[1] || k;

  const load = () => fileService.list(ownerType, ownerId).then(setFiles).catch(() => setFiles([]));
  useEffect(() => { void load(); }, [ownerType, ownerId]); // eslint-disable-line react-hooks/exhaustive-deps

  const pick = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    e.target.value = '';
    if (!f) return;
    setBusy(true);
    try {
      await fileService.upload(ownerType, ownerId, f, kind);
      notify?.(`${f.name} uploaded.`);
      await load();
    } catch (err) {
      notify?.(serverMessage(err, 'The file could not be uploaded.'), 'error');
    } finally {
      setBusy(false);
    }
  };
  const open = (f: StoredFile) => fileService.open(f.id).catch((err) => notify?.(serverMessage(err, 'The file could not be opened.'), 'error'));

  return (
    <HmsSection title="Files" right={canUpload ? (
      <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
        <select aria-label="What the file is" style={{ ...INPUT, height: '32px', width: 'auto' }} value={kind} onChange={(e) => setKind(e.target.value)}>
          {kinds.map(([c, l]) => <option key={c} value={c}>{l}</option>)}
        </select>
        <HmsButton size="sm" icon={Upload} disabled={busy} onClick={() => input.current?.click()}
          title={`PDF, JPG or PNG${maxMb ? `, up to ${maxMb} MB` : ''}`}>{busy ? 'Uploading…' : 'Upload'}</HmsButton>
        <input ref={input} type="file" accept=".pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png" hidden onChange={(e) => void pick(e)} />
      </div>) : undefined}>
      {files === null ? <HmsEmpty>Loading…</HmsEmpty>
        : files.length === 0 ? <HmsEmpty>No files yet.</HmsEmpty>
          : files.map((f, i) => (
            <HmsRow key={f.id} last={i === files.length - 1}
              label={<button type="button" onClick={() => void open(f)} style={{ background: 'none', border: 0, padding: 0, cursor: 'pointer', color: 'inherit', textDecoration: f.withdrawn ? 'line-through' : 'underline', display: 'inline-flex', gap: '6px', alignItems: 'center' }}>
                <FileText size={14} aria-hidden /> {f.name}</button>}
              hint={`${label(f.kind)} · ${size(f.size)} · ${f.uploadedBy}, ${when(f.uploadedAt)}${f.withdrawn ? ` · withdrawn: ${f.withdrawReason}` : ''}`}
              value={f.withdrawn ? <HmsBadge tone="gray">WITHDRAWN</HmsBadge> : f.version > 1 ? <HmsBadge tone="blue">{`V${f.version}`}</HmsBadge> : undefined} />
          ))}
    </HmsSection>
  );
};
