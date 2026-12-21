// Vitals & MEWS: the body of the patient panel's fold-open "Vitals & MEWS" section (HMS design, no pop-up).
// Same fields, the same live MEWS preview and the same save call as the old InpatientVitalsModal.
import React, { useCallback, useEffect, useState } from 'react';
import { Plus } from 'lucide-react';
import { INPUT, HmsBadge, HmsButton, HmsField, HmsNotice } from '../../components/hms';
import { ipdService } from '../../services/ipdService';
import type { InpatientAdmissionRecord, InpatientVitalsRecord } from '../../services/ipdService';
import { Body, Muted, NUM, SubHead, Table } from './sectionParts';

type Avpu = 'ALERT' | 'VOICE' | 'PAIN' | 'UNRESPONSIVE';
type Level = 'NORMAL' | 'YELLOW_WATCH' | 'ORANGE_URGENT' | 'RED_CRITICAL';

// the bedside MEWS bands the pop-up used (the server scores the saved record itself)
function liveMews(sys: number, pulse: number, rr: number, tempF: string, avpu: Avpu): { score: number; level: Level } {
  let s = 0;
  s += sys <= 70 ? 3 : sys <= 80 ? 2 : sys <= 100 ? 1 : sys <= 199 ? 0 : 2;
  s += pulse < 40 ? 2 : pulse <= 50 ? 1 : pulse <= 100 ? 0 : pulse <= 110 ? 1 : pulse <= 129 ? 2 : 3;
  s += rr < 9 ? 2 : rr <= 14 ? 0 : rr <= 20 ? 1 : rr <= 29 ? 2 : 3;
  const t = parseFloat(tempF) || 98.6;
  s += t < 95 ? 2 : t <= 100.4 ? 0 : t <= 101.2 ? 1 : 2;
  s += avpu === 'VOICE' ? 1 : avpu === 'PAIN' ? 2 : avpu === 'UNRESPONSIVE' ? 3 : 0;
  return { score: s, level: s >= 6 ? 'RED_CRITICAL' : s >= 4 ? 'ORANGE_URGENT' : s >= 2 ? 'YELLOW_WATCH' : 'NORMAL' };
}

const TONE: Record<Level, 'red' | 'amber' | 'green'> = { RED_CRITICAL: 'red', ORANGE_URGENT: 'amber', YELLOW_WATCH: 'amber', NORMAL: 'green' };
const LABEL: Record<Level, string> = { RED_CRITICAL: 'CRITICAL', ORANGE_URGENT: 'URGENT', YELLOW_WATCH: 'WATCH', NORMAL: 'STABLE' };
const ADVICE: Record<Level, string> = {
  RED_CRITICAL: 'Call the medical emergency team now and notify the attending consultant.',
  ORANGE_URGENT: 'Vitals hourly; alert the resident doctor on duty.',
  YELLOW_WATCH: 'Under watch: repeat vitals in 4 hours.',
  NORMAL: 'Within the normal range.',
};

export const VitalsSection: React.FC<{ admission: InpatientAdmissionRecord; onRecorded: () => void }> = ({ admission, onRecorded }) => {
  const [rows, setRows] = useState<InpatientVitalsRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  // every reading starts blank: the nurse enters what was measured (gap §30.6 follow-up, 9 Dec 2026)
  const [sys, setSys] = useState('');
  const [dia, setDia] = useState('');
  const [pulse, setPulse] = useState('');
  const [rr, setRr] = useState('');
  const [temp, setTemp] = useState('');
  const [spo2, setSpo2] = useState('');
  const [avpu, setAvpu] = useState<Avpu>('ALERT');
  const [pain, setPain] = useState(0);
  const [notes, setNotes] = useState('');

  const load = useCallback(() => {
    setLoading(true);
    ipdService.getVitals(admission.id).then(setRows).catch(() => setRows([])).finally(() => setLoading(false));
  }, [admission.id]);
  useEffect(load, [load]);

  const scored = [sys, pulse, rr, temp].every((v) => v.trim() !== '');
  const { score, level } = scored ? liveMews(Number(sys), Number(pulse), Number(rr), temp, avpu) : { score: 0, level: 'NORMAL' as Level };

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      await ipdService.recordVitals(admission.id, {
        systolicBp: Number(sys), diastolicBp: Number(dia), pulseBpm: Number(pulse), heartRateBpm: Number(pulse), respiratoryRate: Number(rr),
        respiratoryRateBpm: Number(rr), temperatureF: temp.trim(), spo2Percent: Number(spo2), avpuResponse: avpu, painScore: pain, nurseNotes: notes, clinicalNotes: notes,
      });
      setNotes('');
      for (const clear of [setSys, setDia, setPulse, setRr, setTemp, setSpo2]) clear('');
      load();
      onRecorded();
    } catch (err) {
      const r = (err as { response?: { status?: number; data?: { error?: string } } }).response;
      setError(r?.data?.error ? String(r.data.error).replace(/^Failed to record vitals: /, 'Could not save the vitals: ')
        : r?.status === 403 ? 'You are not allowed to record vitals for this patient.'
        : 'Could not save the vitals. Check the values and try again.');
    } finally {
      setBusy(false);
    }
  };

  const num = (label: string, v: string, set: (s: string) => void) => (
    <HmsField label={label}><input type="number" style={NUM} value={v} onChange={(e) => set(e.target.value)} required /></HmsField>
  );

  return (
    <Body>
      <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
        <Muted>MEWS now</Muted>
        {scored ? <>
          <span style={{ fontSize: '22px', fontWeight: 700 }}>{score}</span>
          <Muted>/ 14</Muted>
          <HmsBadge tone={TONE[level]} dot>{LABEL[level]}</HmsBadge>
          {level === 'NORMAL' && <Muted>{ADVICE[level]}</Muted>}
        </> : <Muted>shows once blood pressure, pulse, breathing rate and temperature are entered.</Muted>}
      </div>
      {scored && level !== 'NORMAL' && <HmsNotice tone={TONE[level] === 'red' ? 'red' : 'amber'}>{ADVICE[level]}</HmsNotice>}

      <form onSubmit={save} style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(150px, 1fr))', gap: '10px' }}>
          <HmsField label="Blood pressure (mmHg)">
            <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
              <input type="number" style={NUM} value={sys} onChange={(e) => setSys(e.target.value)} aria-label="Systolic" required />
              <span>/</span>
              <input type="number" style={NUM} value={dia} onChange={(e) => setDia(e.target.value)} aria-label="Diastolic" required />
            </div>
          </HmsField>
          {num('Pulse (bpm)', pulse, setPulse)}
          {num('Respiratory rate (/min)', rr, setRr)}
          <HmsField label="Temperature (°F)"><input style={NUM} value={temp} onChange={(e) => setTemp(e.target.value)} required /></HmsField>
          {num('SpO₂ (%)', spo2, setSpo2)}
          <HmsField label="Consciousness (AVPU)">
            <select style={INPUT} value={avpu} onChange={(e) => setAvpu(e.target.value as Avpu)}>
              <option value="ALERT">Alert</option>
              <option value="VOICE">Responds to voice</option>
              <option value="PAIN">Responds to pain</option>
              <option value="UNRESPONSIVE">Unresponsive</option>
            </select>
          </HmsField>
          <HmsField label="Pain (0–10)"><input type="number" style={NUM} value={pain} onChange={(e) => setPain(Number(e.target.value))} required min={0} max={10} /></HmsField>
        </div>
        <HmsField label="Nursing remarks (optional)">
          <input style={INPUT} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="e.g. mild pain at the surgical site, O₂ 2 L/min by nasal cannula" />
        </HmsField>
        {error && <HmsNotice tone="red">{error}</HmsNotice>}
        <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
          <HmsButton variant="primary" icon={Plus} submit disabled={busy}>{busy ? 'Saving…' : 'Record vitals'}</HmsButton>
        </div>
      </form>

      <SubHead>Earlier readings ({rows.length})</SubHead>
      {loading ? <Muted>Loading…</Muted> : rows.length === 0 ? <Muted>No vitals recorded yet.</Muted> : (
        <Table head={['Time', 'BP', 'Pulse', 'RR', 'Temp', 'SpO₂', 'AVPU', 'MEWS', 'By', 'Remarks']} rows={rows.map((v) => {
          const lv = (v.alertLevel || 'NORMAL') as Level;
          return [
            new Date(v.recordedAt).toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }),
            `${v.systolicBp}/${v.diastolicBp}`, v.pulseBpm || v.heartRateBpm, v.respiratoryRate || v.respiratoryRateBpm, `${v.temperatureF}°F`,
            `${v.spo2Percent}%`, String(v.avpuResponse || '').toLowerCase(),
            <HmsBadge key="m" tone={TONE[lv] || 'gray'}>{`${v.mewsScore} · ${LABEL[lv] || lv}`}</HmsBadge>,
            v.cosignStatus ? (
              <span key="by" style={{ display: 'inline-flex', flexDirection: 'column', gap: '2px' }}>
                <span>{v.nurseName || '—'}</span>
                <HmsBadge tone={v.cosignStatus === 'SIGNED' ? 'green' : v.cosignStatus === 'REJECTED' ? 'red' : 'amber'}>
                  {v.cosignStatus === 'SIGNED' ? `Signed · ${v.cosignedByName || v.forDoctorName}`
                    : v.cosignStatus === 'REJECTED' ? `Rejected · ${v.cosignedByName || v.forDoctorName}`
                    : `Awaiting ${v.forDoctorName || 'doctor'}'s sign`}
                </HmsBadge>
              </span>
            ) : (v.nurseName || '—'),
            v.clinicalNotes || v.nurseNotes || '—',
          ];
        })} />
      )}
    </Body>
  );
};
