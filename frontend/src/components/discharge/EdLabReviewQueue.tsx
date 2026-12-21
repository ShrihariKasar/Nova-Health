// Emergency lab tests that are not in the Lab catalogue (decision 9 Nov 2026). Nothing is a Lab order or a charge
// until the Lab maps it to a catalogue test here; otherwise the Lab asks for a catalogue item (and may run the sample
// on a paper request form meanwhile, noted). The Emergency doctor sees the test as not confirmed until then.
import React, { useCallback, useEffect, useState } from 'react';
import { Link2, RefreshCw } from 'lucide-react';
import { HmsBadge, HmsButton, HmsEmpty, HmsNotice, HmsRow, HmsSection, HMS, INPUT } from '../hms';
import api from '../../services/api';

type Row = { id: string; name: string; state: string; edNumber: string; patient: string; uhid: string; orderedBy: string; orderedAt: string; note: string; instructions: string };
type Test = { id: string; name: string; test_code?: string };
const when = (iso: string) => new Date(iso).toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });
const err = (e: unknown, f: string) => (e as { response?: { data?: { error?: string } } })?.response?.data?.error || f;

export const useEdLabReviewCount = () => {
  const [n, setN] = useState<number | undefined>(undefined);
  useEffect(() => {
    const read = () => api.get('/emergency/lab-review').then((r) => setN(r.data.rows.filter((x: Row) => x.state === 'NEEDS_REVIEW').length)).catch(() => setN(undefined));
    void read();
    const t = window.setInterval(read, 60000);
    return () => window.clearInterval(t);
  }, []);
  return n;
};

export const EdLabReviewQueue: React.FC<{ notify?: (m: string, tone?: 'success' | 'error') => void }> = ({ notify }) => {
  const [rows, setRows] = useState<Row[] | null>(null);
  const [error, setError] = useState('');
  const [open, setOpen] = useState<{ id: string; mode: 'map' | 'request'; q: string; hits: Test[]; testId: string; note: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const load = useCallback(() => api.get('/emergency/lab-review').then((r) => { setRows(r.data.rows); setError(''); })
    .catch((e) => setError(err(e, 'The review list could not be loaded.'))), []);
  useEffect(() => { void load(); }, [load]);
  useEffect(() => {
    if (!open || open.mode !== 'map' || open.q.trim().length < 2) return;
    const t = window.setTimeout(() => {
      api.get('/lab/tests/', { params: { search: open.q.trim() } })
        .then((r) => setOpen((o) => (o ? { ...o, hits: (Array.isArray(r.data) ? r.data : r.data.results || []).slice(0, 8) } : o))).catch(() => undefined);
    }, 250);
    return () => window.clearTimeout(t);
  }, [open?.q, open?.mode]);   // eslint-disable-line react-hooks/exhaustive-deps

  const act = async () => {
    if (!open) return;
    setBusy(true);
    try {
      if (open.mode === 'map') await api.post(`/emergency/lab-review/${open.id}/map`, { testId: open.testId });
      else await api.post(`/emergency/lab-review/${open.id}/request-item`, { note: open.note.trim() });
      notify?.(open.mode === 'map' ? 'Mapped: the Lab order and its charge are made' : 'Catalogue item requested');
      setOpen(null);
      await load();
    } catch (e) {
      const m = err(e, 'Could not save.');
      notify ? notify(m, 'error') : setError(m);
    } finally {
      setBusy(false);
    }
  };

  const waiting = rows?.filter((r) => r.state === 'NEEDS_REVIEW') || [];
  const requested = rows?.filter((r) => r.state === 'CATALOGUE_REQUESTED') || [];
  const item = (r: Row, i: number, all: Row[]) => (
    <HmsRow key={r.id} last={i === all.length - 1}
      label={<><b>{r.name}</b> · {r.patient} · {r.uhid}</>}
      hint={<>
        {r.edNumber} · ordered by {r.orderedBy || '—'} · {when(r.orderedAt)}{r.note ? ` · ${r.note}` : ''}
        {open?.id === r.id && (
          <span style={{ display: 'block', marginTop: '8px' }}>
            {open.mode === 'map' ? <>
              <input autoFocus aria-label="Find the catalogue test" placeholder="Find the catalogue test it is" value={open.q}
                onChange={(e) => setOpen({ ...open, q: e.target.value, testId: '' })} style={{ ...INPUT, height: '34px' }} />
              {open.hits.map((t) => (
                <button key={t.id} type="button" onClick={() => setOpen({ ...open, testId: t.id, q: t.name, hits: [] })}
                  style={{ display: 'block', width: '100%', textAlign: 'left', padding: '6px 10px', border: `1px solid ${HMS.divider}`, background: '#fff', cursor: 'pointer', font: 'inherit' }}>
                  {t.name}{t.test_code ? ` · ${t.test_code}` : ''}
                </button>
              ))}
            </> : (
              <input autoFocus aria-label="Catalogue request" placeholder="Which catalogue item is needed; sample on a paper form meanwhile?" value={open.note}
                onChange={(e) => setOpen({ ...open, note: e.target.value })} style={{ ...INPUT, height: '34px' }} />
            )}
            <span style={{ display: 'flex', gap: '6px', marginTop: '6px' }}>
              <HmsButton size="sm" variant="primary" disabled={busy || (open.mode === 'map' ? !open.testId : open.note.trim().length < 5)} onClick={() => void act()}>
                {open.mode === 'map' ? 'Map and order' : 'Request catalogue item'}
              </HmsButton>
              <HmsButton size="sm" variant="ghost" onClick={() => setOpen(null)}>Cancel</HmsButton>
            </span>
          </span>
        )}
      </>}
      value={open?.id === r.id ? undefined : (
        <span style={{ display: 'inline-flex', gap: '6px', alignItems: 'center' }}>
          <HmsBadge tone={r.state === 'NEEDS_REVIEW' ? 'amber' : 'blue'}>{r.state === 'NEEDS_REVIEW' ? 'TO REVIEW' : 'ITEM REQUESTED'}</HmsBadge>
          <HmsButton size="sm" variant="primary" icon={Link2} onClick={() => setOpen({ id: r.id, mode: 'map', q: r.name, hits: [], testId: '', note: '' })}>Map</HmsButton>
          {r.state === 'NEEDS_REVIEW' && <HmsButton size="sm" variant="ghost" onClick={() => setOpen({ id: r.id, mode: 'request', q: '', hits: [], testId: '', note: '' })}>Request item</HmsButton>}
        </span>
      )}
    />
  );
  return (
    <>
      {error && <HmsNotice tone="red">{error}</HmsNotice>}
      <HmsNotice tone="blue">
        Emergency tests that are not in the Lab catalogue. They are not Lab orders and are not charged until mapped. All Emergency tests are urgent:
        if a sample cannot wait, run it on a paper request form and say so in the catalogue request.
      </HmsNotice>
      <HmsSection title={`To review (${rows ? waiting.length : '—'})`} right={<HmsButton size="sm" variant="ghost" icon={RefreshCw} onClick={() => void load()}>Refresh</HmsButton>}>
        {!rows ? <HmsEmpty>Loading…</HmsEmpty> : !waiting.length ? <HmsEmpty>Nothing to review.</HmsEmpty> : waiting.map(item)}
      </HmsSection>
      {requested.length > 0 && <HmsSection title={`Catalogue item requested (${requested.length})`} defaultOpen={false}>{requested.map(item)}</HmsSection>}
    </>
  );
};
