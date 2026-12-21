// Radiology phase 8 screen: PACS / images. Shows the connection, a study lookup by accession number, which of the
// recent studies have PACS images, and the go-live checklist. Works (read-only) with no PACS: it then says so, and
// Radiology keeps working from the uploaded files.
import React, { useEffect, useState } from 'react';
import { CheckCircle2, CircleDashed, Images, Search, Server } from 'lucide-react';
import { PANEL, HmsBadge, HmsButton, HmsEmpty, HmsNotice, HmsRow, HmsSection, INPUT } from '../../../components/hms';
import { MODALITY_NAME, radiologyOrders, radiologyPacs, radiologyReports } from '../../../services/radiologyService';
import type { PacsImages, RadState, ReportingRow } from '../../../services/radiologyService';

type Status = Awaited<ReturnType<typeof radiologyPacs.status>>;
const when = (s: string) => new Date(s).toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });

const STEPS: [string, string][] = [
  ['Choose the PACS', 'Vendor, or self-hosted Orthanc (free, open source). Decided by the hospital.'],
  ['Connect it to the HMS', 'Set PACS_URL (and PACS_VIEWER_URL, PACS_USER, PACS_PASSWORD) on the server.'],
  ['Machines send images', 'Each CT / MRI / X-ray / USG console sends DICOM to the PACS, with the order\'s accession number.'],
  ['Modality worklist', 'Machines read the patient list from the HMS, so nobody types the patient at the console.'],
  ['Retention and backup', 'Agree how long images are kept (PC-PNDT longer) and where the backup is.'],
  ['Downtime procedure', 'When the PACS is down: keep scanning, upload key images to the order, send to PACS later.'],
];

export const PacsView: React.FC<{ state: RadState }> = () => {
  const [status, setStatus] = useState<Status | null>(null);
  const [code, setCode] = useState('');
  const [lookup, setLookup] = useState<{ accession: string; result: PacsImages | null; error?: string } | null>(null);
  const [recent, setRecent] = useState<ReportingRow[] | null>(null);
  const [images, setImages] = useState<Record<string, PacsImages | null>>({});

  useEffect(() => { radiologyPacs.status().then(setStatus).catch(() => setStatus({ enabled: false })); }, []);
  useEffect(() => {
    Promise.all([radiologyReports.worklist('todo'), radiologyReports.worklist('signed')])
      .then(([a, b]) => setRecent([...a, ...b].slice(0, 12))).catch(() => setRecent([]));
  }, []);
  const connected = !!status?.enabled && !!status.reachable;
  useEffect(() => {
    if (!connected || !recent) return;
    recent.forEach((r) => { radiologyPacs.images(r.id).then((x) => setImages((m) => ({ ...m, [r.id]: x }))).catch(() => setImages((m) => ({ ...m, [r.id]: null }))); });
  }, [connected, recent]);

  const find = async () => {
    const acc = code.trim().toUpperCase();
    try {
      const day = await radiologyOrders.worklist();
      const hit = day.orders.find((o) => o.accession === acc) || recent?.find((r) => r.accession === acc);
      if (!hit) { setLookup({ accession: acc, result: null, error: 'No order with this accession number on today\'s list or in recent reports.' }); return; }
      setLookup({ accession: acc, result: await radiologyPacs.images(hit.id) });
    } catch {
      setLookup({ accession: acc, result: null, error: 'The lookup failed.' });
    }
  };

  const badge = !status ? <HmsBadge tone="gray">CHECKING</HmsBadge> : !status.enabled ? <HmsBadge tone="gray">NOT CONNECTED</HmsBadge>
    : status.reachable ? <HmsBadge tone="green">CONNECTED</HmsBadge> : <HmsBadge tone="red">NOT REACHABLE</HmsBadge>;
  const res = lookup?.result;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
      {status && !status.enabled && (
        <HmsNotice tone="blue">No PACS is connected yet. Radiology works from the files uploaded on each order (machine PDFs, key images); this screen comes alive once the hospital connects a PACS.</HmsNotice>
      )}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: '16px' }}>
        <div style={{ ...PANEL, padding: '18px 20px' }}>
          <HmsSection title="PACS connection" right={badge}>
            <HmsRow label={<span style={{ display: 'inline-flex', gap: '6px', alignItems: 'center' }}><Server size={14} aria-hidden /> Image archive</span>}
              hint={!status?.enabled ? 'Not configured on the server' : status.reachable ? `${status.name || 'PACS'} ${status.version || ''}`.trim() : status.message}
              value={status?.enabled ? (status.reachable ? 'Online' : 'Offline') : '—'} />
            <HmsRow label="Matching" hint="Images are matched to an order by its accession number (e.g. RAD-2610-00001)" value="Accession" />
            <HmsRow label="Viewer" hint="Opens in the PACS's own web viewer, in a new tab" value={connected ? 'Ready' : '—'} />
            <HmsRow label="Modality worklist" hint="Machines read the patient list from the HMS" value="Not set up" last />
          </HmsSection>
        </div>
        <div style={{ ...PANEL, padding: '18px 20px' }}>
          <HmsSection title="Find a study">
            <div style={{ display: 'flex', gap: '8px', marginBottom: '10px' }}>
              <input aria-label="Accession number" style={INPUT} placeholder="Accession number, e.g. RAD-2610-00001" value={code}
                onChange={(e) => setCode(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && code.trim()) void find(); }} />
              <HmsButton icon={Search} disabled={!code.trim()} onClick={() => void find()}>Find</HmsButton>
            </div>
            {!lookup ? <HmsEmpty>Look up a study's images by its accession number.</HmsEmpty>
              : lookup.error ? <HmsNotice tone="amber">{lookup.error}</HmsNotice>
                : !res?.enabled ? <HmsNotice tone="blue">{lookup.accession}: the order exists; no PACS is connected, so its images are the uploaded files on the order.</HmsNotice>
                  : !res.reachable ? <HmsNotice tone="amber">The PACS did not answer. {res.message}</HmsNotice>
                    : !res.found ? <HmsNotice tone="blue">{lookup.accession}: no images in the PACS yet.</HmsNotice>
                      : <HmsRow label={res.study?.description || lookup.accession} hint={`${res.study?.series} series · ${res.study?.studyDate}`}
                        value={<HmsButton size="sm" icon={Images} onClick={() => window.open(res.viewerUrl, '_blank', 'noopener')}>Open images</HmsButton>} last />}
          </HmsSection>
        </div>
      </div>

      <div style={{ ...PANEL, padding: '18px 20px' }}>
        <HmsSection title="Recent studies">
          {recent === null ? <HmsEmpty>Loading…</HmsEmpty> : recent.length === 0 ? <HmsEmpty>No scanned studies yet.</HmsEmpty> : recent.map((r, i) => {
            const im = images[r.id];
            const value = !connected ? <HmsBadge tone="gray">UPLOADED FILES</HmsBadge>
              : im === undefined ? <HmsBadge tone="gray">CHECKING</HmsBadge>
                : im?.found ? <HmsButton size="sm" icon={Images} onClick={() => window.open(im.viewerUrl, '_blank', 'noopener')}>Open</HmsButton>
                  : <HmsBadge tone="amber">NOT IN PACS</HmsBadge>;
            return <HmsRow key={r.id} last={i === recent.length - 1} label={`${r.accession} · ${r.patient.name} · ${r.study.name}`}
              hint={`${MODALITY_NAME[r.study.modality] || r.study.modality} · scanned ${when(r.scannedAt)}${r.signedBy ? ` · reported by ${r.signedBy}` : ''}`} value={value} />;
          })}
        </HmsSection>
      </div>

      <div style={{ ...PANEL, padding: '18px 20px' }}>
        <HmsSection title="Going live with a PACS">
          {STEPS.map(([title, hint], i) => {
            const done = (i === 1 && !!status?.enabled) || (i === 0 && !!status?.enabled);
            return <HmsRow key={title} last={i === STEPS.length - 1}
              label={<span style={{ display: 'inline-flex', gap: '6px', alignItems: 'center' }}>{done ? <CheckCircle2 size={14} color="#16a34a" aria-hidden /> : <CircleDashed size={14} color="#9ca3af" aria-hidden />}{`${i + 1}. ${title}`}</span>}
              hint={hint} value={<HmsBadge tone={done ? 'green' : 'gray'}>{done ? 'DONE' : 'TO DO'}</HmsBadge>} />;
          })}
        </HmsSection>
      </div>
    </div>
  );
};
