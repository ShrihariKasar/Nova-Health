// Front Desk & Reception — dialogs: register / edit a patient (with duplicate check), issue a walk-in token,
// book or reschedule an appointment on the slot grid, collect the desk fee, reassign a doctor, open / close the
// counter shift with a cash count, allocate or transfer a day-care bed, and a reason prompt.
import React, { useEffect, useMemo, useState } from 'react';
import { UserPlus, Ticket, CalendarPlus, Banknote, Shuffle, Lock, LockOpen, BedDouble, ArrowRightLeft, Search, Save } from 'lucide-react';
import { HmsButton, HmsField, HmsModal, HmsNotice, HmsRow, HmsSection, HmsToggle, INPUT, TEXTAREA, HMS, HmsChoiceChips } from '../../components/hms';
import { useUiPrefs } from '../../styles/useUiPrefs';
import { T } from '../../styles/tokens';
import { splitName, quickRegisterError, possibleDuplicates, prefillFromQuery, sameMobile } from './visitForm';
import type { QuickForm } from './visitForm';
import { useMobileFamily } from './useMobileFamily';
import type { MobileFamilyState } from './useMobileFamily';
import { patientJourneyService, DailyCounterSession, FlatCampusBed, SharedAppointment, SharedPatient, SharedQueueToken } from '../../services/patientJourneyService';
import { useCurrency } from '../../config/currency';
import { getDepartmentDoctors, getDepartmentWorkspaceById } from '../department/departmentWorkspaceStore';
import {
  DeskDoctor, ReceptionData, MONO, SLOTS, fmtDate, isCancelled, isDone, isWaiting, isWithDoctor, nextTokenNo, nowTime, patientName, sameDoctor, slotMinutes, todayIso, tokenLabel,
  localStamp,
  blockFor,
  issuedAt,
  OPD_DEPT,
  refreshCounterShift,
  openCounterShift,
  closeCounterShift,
} from './receptionData';
import { closeNeedsNote, MIN_NOTE, serverError } from './serverShift';
import { createPatientError, saveError } from '../../services/patientSyncBody';
import { fetchPatientByUhid, useServerPatients } from './useServerPatients';
import { mergePatients } from './serverPatients';
import { VisitKind, feeFor, recordDeskPayment } from './deskFees';
import { opdActions } from '../../services/opdActions';
import api from '../../services/api';
import { ageFromDob, AGE_NOT_KNOWN } from '../../lib/age';

/** /opd/doctors: the server's doctors with the clinics each works in (doctor-access Phase 3B). */
type ServerDoctor = { id: string; staffRef: string; name: string; clinics: { code: string; name: string; fee: number }[] };
/** The server's price for a token (12 Nov 2026): the same pricing it applies when it issues the token. */
type FeeQuote = {
  clinic: string | null; total: number; lines: { code: string; label: string; amount: number }[];
  followUp: { allowed: boolean; reason: string; detail: string; windowDays: number };
};

type Notify = (message: string, tone?: 'success' | 'error') => void;

const isFirstVisit = (p: SharedPatient | undefined, data: ReceptionData) => !!p && !p.visitsCount && !data.queue.some((t) => t.uhid === p.uhid);

/* ---------------- new visit: now or later (new look) ---------------- */

export type VisitWhenValue = 'now' | 'later';
/** Top of the "New visit" pop-up: a walk-in token now, or a booked slot later. */
export const VisitWhen: React.FC<{ value: VisitWhenValue; onChange: (v: VisitWhenValue) => void }> = ({ value, onChange }) => (
  <HmsField label="When">
    <HmsChoiceChips label="When" value={value} onChange={(v) => onChange(v as VisitWhenValue)}
      items={[{ key: 'now', label: 'Now · walk-in token' }, { key: 'later', label: 'Later · book a slot' }]} />
  </HmsField>
);

/* ---------------- one mobile for a family (18 Dec 2026) ---------------- */

/** Who already uses this mobile: from the server when signed in (it holds the limit); on a demo sign-in, this desk's list. */
const useFamilyOnMobile = (phone: string, deskPatients: SharedPatient[], enabled = true): MobileFamilyState => {
  const server = useMobileFamily(phone, enabled && opdActions.server());
  if (!enabled) return { limit: null, count: 0, patients: [] };
  if (opdActions.server()) return server;
  const here = sameMobile(deskPatients, phone);
  return { limit: null, count: here.length, patients: here };
};

/** "This mobile already has {limit} patients…" when the server's limit is reached, else ''. */
const familyFullReason = ({ limit, count }: MobileFamilyState): string =>
  limit !== null && count >= limit ? `This mobile already has ${limit} patients. Use another number.` : '';

/** The family on this mobile: pick one of them (a returning patient) or register a new family member on it. */
const MobileFamilyNotice: React.FC<{ family: MobileFamilyState; onUse?: (p: SharedPatient) => void }> = ({ family, onUse }) => {
  const { limit, count, patients } = family;
  if (!patients.length) return null;
  const full = familyFullReason(family);
  return (
    <HmsNotice tone={full ? 'red' : 'blue'}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
        <span>This mobile is used by {count} patient{count === 1 ? '' : 's'}:</span>
        {patients.map((p) => (
          <div key={p.uhid} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', flexWrap: 'wrap' }}>
            <span>{patientName(p)} · {p.uhid} · {p.age ? `${p.age}` : '—'} {String(p.gender || '').charAt(0).toUpperCase()}</span>
            {onUse && <HmsButton size="sm" onClick={() => onUse(p)}>Use this patient</HmsButton>}
          </div>
        ))}
        <span>{full || `A different person? Register them on the same number (${limit !== null ? `${count} of ${limit}` : count} used).`}</span>
      </div>
    </HmsNotice>
  );
};

/** "+ New patient" inside the patient search: four fields, the same registration call as the full form. */
export const QuickRegister: React.FC<{
  patients: SharedPatient[];
  initialQuery: string;
  onDone: (p: SharedPatient) => void;
  onCancel: () => void;
  onMore?: () => void;
  notify: Notify;
}> = ({ patients, initialQuery, onDone, onCancel, onMore, notify }) => {
  const [f, setF] = useState<QuickForm>(() => prefillFromQuery(initialQuery));
  const [busy, setBusy] = useState(false);
  // the same person: the same name and age (signed in, the hospital server is asked too: the desk list holds this
  // session's patients only); the same mobile is a family, listed by MobileFamilyNotice with the server's count
  const dupServer = useServerPatients(f.name, opdActions.server() && f.name.trim().length > 3);
  const dupes = possibleDuplicates(mergePatients(patients, dupServer.rows), f);
  const family = useFamilyOnMobile(f.phone, patients);
  const error = quickRegisterError(f);
  const reason = error || familyFullReason(family);
  const showReason = !!(f.name.trim() || f.phone.trim());
  // R10: the server gives the UHID; nothing is kept here unless it answered
  const save = async () => {
    if (reason) return notify(reason, 'error');
    const { first, last } = splitName(f.name);
    const draft = {
      visitsCount: 0, outstandingDue: 0, recentVisits: [],
      firstName: first, lastName: last, phone: f.phone.trim(), dob: '', age: Number(f.age), gender: f.gender,
      bloodGroup: '', idType: 'Aadhaar', idNumber: '', emergencyContact: '', insurance: 'Self pay', allergies: [], chronicConditions: [],
    } as unknown as Omit<SharedPatient, 'uhid'>;
    setBusy(true);
    try {
      onDone(await patientJourneyService.createPatient(draft));
    } catch (err) {
      notify(createPatientError(err), 'error');
      setBusy(false);
    }
  };
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '12px', padding: '14px', border: `1px solid ${T['border-card']}`, borderRadius: T['r-md'], background: T['surface-subtle'] }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
        <UserPlus size={16} style={{ color: T.primary }} />
        <strong style={{ color: T.text }}>New patient</strong>
        <span style={{ flex: 1 }} />
        {onMore && <HmsButton size="sm" variant="ghost" onClick={onMore}>More details</HmsButton>}
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 2fr) minmax(0, 1fr)', gap: '12px' }}>
        <HmsField label="Full name" htmlFor="qr-name" required>
          <input id="qr-name" autoFocus style={INPUT} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} placeholder="e.g. Priya Mehta" />
        </HmsField>
        <HmsField label="Age (years)" htmlFor="qr-age" required>
          <input id="qr-age" style={INPUT} inputMode="numeric" value={f.age} onChange={(e) => setF({ ...f, age: e.target.value.replace(/\D/g, '').slice(0, 3) })} />
        </HmsField>
        <HmsField label="Mobile" htmlFor="qr-phone" required>
          <input id="qr-phone" style={INPUT} inputMode="tel" value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} placeholder="10-digit mobile" />
        </HmsField>
        <HmsField label="Gender" required>
          <HmsChoiceChips label="Gender" value={f.gender} onChange={(g) => setF({ ...f, gender: g })} items={[{ key: 'FEMALE', label: 'Female' }, { key: 'MALE', label: 'Male' }, { key: 'OTHER', label: 'Other' }]} />
        </HmsField>
      </div>
      {dupes.length > 0 && (
        <HmsNotice tone="amber" action={<span style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>{dupes.map((d) => <HmsButton key={d.uhid} size="sm" onClick={() => onDone(d)}>Use {d.uhid}</HmsButton>)}</span>}>
          Same name and age: {dupes.map((d) => `${patientName(d)} (${d.uhid})`).join('; ')}. If it is the same person, use the existing record.
        </HmsNotice>
      )}
      <MobileFamilyNotice family={family} onUse={onDone} />
      <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px' }}>
        <HmsButton size="sm" onClick={onCancel}>Back to search</HmsButton>
        <HmsButton size="sm" variant="primary" icon={UserPlus} onClick={save} disabled={!!reason || busy} title={reason || undefined}>{busy ? 'Registering…' : 'Register & continue'}</HmsButton>
      </div>
      {showReason && reason && (
        <div role="status" style={{ textAlign: 'right', fontSize: '13px', color: T['text-secondary'] }}>{reason}</div>
      )}
    </div>
  );
};

/* ---------------- patient picker ---------------- */

/** The server finds a UHID whatever its case; the picker must match the same way or it waits for it forever. */
const sameUhid = (a: string, b: string) => a.trim().toUpperCase() === b.trim().toUpperCase();

export const PatientPicker: React.FC<{ patients: SharedPatient[]; value: string; onChange: (uhid: string) => void; onRegister?: () => void; id: string; quick?: { notify: Notify } }> = ({ patients, value, onChange, onRegister, id, quick }) => {
  const [q, setQ] = useState('');
  const [adding, setAdding] = useState(false);
  const term = q.trim().toLowerCase();
  const digits = term.replace(/\D/g, '');
  // signed in, the search asks the hospital server (the desk list holds this session's patients only)
  const server = useServerPatients(q, opdActions.server() && term.length >= 2);
  const local = term
    ? patients.filter((p) => patientName(p).toLowerCase().includes(term) || p.uhid.toLowerCase().includes(term) || (digits.length >= 4 && p.phone.replace(/\D/g, '').includes(digits)))
    : [];
  const hits = mergePatients(local, term && server.query === q.trim() ? server.rows : []).slice(0, 6);
  const chosen = patients.find((p) => sameUhid(p.uhid, value));
  /** A server patient is kept on this desk for the session so the dialogs can read it. */
  const choose = (p: SharedPatient) => {
    if (!patients.some((x) => x.uhid === p.uhid)) patientJourneyService.rememberPatient(p);
    onChange(p.uhid);
    setQ('');
  };
  // a preset patient (a follow-up, a booking) not opened at this desk yet is loaded from the server
  const [lookup, setLookup] = useState<{ uhid: string; problem: 'missing' | 'failed' } | null>(null);
  const needLookup = !!value && !chosen && opdActions.server();
  useEffect(() => {
    if (!needLookup) return undefined;
    let live = true;
    fetchPatientByUhid(value).then(
      (p) => {
        if (!live) return;
        if (p) patientJourneyService.rememberPatient(p);
        else setLookup({ uhid: value, problem: 'missing' });
      },
      () => live && setLookup({ uhid: value, problem: 'failed' }),
    );
    return () => {
      live = false;
    };
  }, [needLookup, value]);
  const lookupProblem = needLookup && lookup?.uhid === value ? lookup.problem : null;
  // Once a patient is chosen the search gives way to the patient card; "Change" brings the search back
  if (chosen) {
    return (
      <div style={{ display: 'flex', alignItems: 'center', gap: '12px', padding: '10px 12px', border: `1px solid ${HMS.primaryBorder}`, background: HMS.primaryTint, borderRadius: '10px', fontSize: '13px', color: HMS.text }}>
        <div style={{ flex: 1, minWidth: 0 }}>
          <strong>{patientName(chosen)}</strong> · <span style={MONO}>{chosen.uhid}</span> · {chosen.age ? `${chosen.age} y` : 'age —'} · {chosen.phone || 'no phone'}
          {(chosen.allergies || []).length > 0 && <span style={{ color: '#dc2626' }}> · Allergies: {(chosen.allergies || []).join(', ')}</span>}
        </div>
        <HmsButton
          size="sm"
          onClick={() => {
            onChange('');
            setTimeout(() => document.getElementById(id)?.focus(), 0);
          }}
        >
          Change
        </HmsButton>
      </div>
    );
  }
  if (adding && quick) {
    return <QuickRegister patients={patients} initialQuery={q} notify={quick.notify} onCancel={() => setAdding(false)} onMore={onRegister}
      onDone={(p) => { setAdding(false); choose(p); }} />;
  }
  if (needLookup && !lookupProblem) {
    return <div role="status" style={{ padding: '10px 12px', fontSize: '13px', color: HMS.textSecondary }}>Loading patient <span style={MONO}>{value}</span> from the hospital server…</div>;
  }
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
      {lookupProblem === 'failed' && <HmsNotice tone="red">Could not load patient {value} from the hospital server. Search for the patient below.</HmsNotice>}
      {lookupProblem === 'missing' && <HmsNotice tone="amber">Patient {value} was not found on the hospital server. Search by name or mobile.</HmsNotice>}
      {server.failed && term.length >= 2 && <HmsNotice tone="red">Could not search the hospital server. Only patients opened at this desk since sign-in are listed.</HmsNotice>}
      <div style={{ position: 'relative' }}>
        <Search size={18} color={HMS.primary} style={{ position: 'absolute', left: '12px', top: '11px', pointerEvents: 'none' }} />
        <input id={id} autoFocus style={{ ...INPUT, paddingLeft: '40px' }} value={q} onChange={(e) => setQ(e.target.value)} placeholder="Name, UHID or mobile number" aria-label="Find patient" />
      </div>
      {hits.length > 0 && (
        <div role="listbox" aria-label="Matching patients" style={{ border: `1px solid ${HMS.border}`, borderRadius: '10px', overflow: 'hidden' }}>
          {hits.map((p) => (
            <button
              key={p.uhid}
              type="button"
              role="option"
              aria-selected={p.uhid === value}
              onClick={() => choose(p)}
              style={{ width: '100%', textAlign: 'left', display: 'flex', justifyContent: 'space-between', gap: '8px', padding: '10px 12px', border: 'none', borderBottom: `1px solid ${HMS.divider}`, background: p.uhid === value ? HMS.primaryTint : '#ffffff', cursor: 'pointer', fontSize: '14px' }}
            >
              <span>
                {patientName(p)} <span style={{ ...MONO, color: HMS.textSecondary }}>· {p.uhid}</span>
              </span>
              <span style={{ fontSize: '12px', color: HMS.textSecondary }}>
                {p.age ? `${p.age}y` : ''} {p.gender ? String(p.gender).charAt(0) : ''} · {p.phone}
              </span>
            </button>
          ))}
        </div>
      )}
      {quick && (
        <button type="button" onClick={() => setAdding(true)} style={{ alignSelf: 'flex-start', display: 'inline-flex', alignItems: 'center', gap: '6px', background: 'none', border: 'none', padding: 0, color: T.primary, fontWeight: 600, cursor: 'pointer', fontSize: T['fs-sm'] }}>
          <UserPlus size={15} /> {term && !hits.length ? `No match for “${q}” · register a new patient` : 'New patient? Register here'}
        </button>
      )}
      {!quick && term && !hits.length && (
        <HmsNotice tone="blue" action={onRegister && <HmsButton size="sm" icon={UserPlus} onClick={onRegister}>Register</HmsButton>}>
          No patient matches “{q}”.
        </HmsNotice>
      )}
    </div>
  );
};

/* ---------------- register / edit patient ---------------- */

const BLOOD = ['Unknown', 'A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'];
const ID_TYPES = ['Aadhaar', 'ABHA ID', 'PAN', 'Passport', 'Driving licence', 'Voter ID', 'Other'];
const PAYERS = ['Self pay', 'Insurance / TPA', 'Corporate', 'Government scheme'];

export const RegisterPatientModal: React.FC<{
  data: ReceptionData;
  editing?: SharedPatient | null;
  initialQuery?: string;
  onClose: () => void;
  onSaved: (p: SharedPatient, next: 'token' | 'book' | null) => void;
  onUseExisting?: (p: SharedPatient) => void;
  notify: Notify;
}> = ({ data, editing, initialQuery, onClose, onSaved, onUseExisting, notify }) => {
  const e = editing;
  const [f, setF] = useState(() => ({
    firstName: e?.firstName || (initialQuery && !/\d/.test(initialQuery) ? initialQuery.split(' ')[0] : ''),
    lastName: e?.lastName || (initialQuery && !/\d/.test(initialQuery) ? initialQuery.split(' ').slice(1).join(' ') : ''),
    dob: e?.dob || '',
    age: e?.age ? String(e.age) : '',
    gender: e ? String(e.gender).toUpperCase() : '',
    blood: e?.bloodGroup || 'Unknown',
    phone: e?.phone || (initialQuery && /\d{6,}/.test(initialQuery) ? initialQuery : ''),
    idType: e?.idType || 'Aadhaar',
    idNumber: e?.idNumber || '',
    emergency: e?.emergencyContact || '',
    payer: e?.insurance?.split(' ')[0] === 'Self' || !e?.insurance ? 'Self pay' : PAYERS.find((x) => e.insurance.startsWith(x)) || 'Insurance / TPA',
    policy: e?.insurance && !e.insurance.startsWith('Self') ? e.insurance.split('·').slice(1).join('·').trim() : '',
    allergies: (e?.allergies || []).join(', '),
    chronic: (e?.chronicConditions || []).join(', '),
  }));
  const set = (k: keyof typeof f) => (ev: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => setF({ ...f, [k]: ev.target.value });
  const age = f.dob ? ageFromDob(f.dob) : Number(f.age) || 0;   // D6: a birth date that is not real gives no age
  const digits = f.phone.replace(/\D/g, '');

  // the same person: the same name and age (signed in, the hospital server is asked too: the desk list holds this
  // session's patients only); the same mobile is a family, listed by MobileFamilyNotice with the server's count (18 Dec 2026)
  const dupServer = useServerPatients(`${f.firstName} ${f.lastName}`.trim(), opdActions.server() && !e && `${f.firstName} ${f.lastName}`.trim().length > 3);
  const dupes = useMemo(() => {
    if (e) return [];
    const name = `${f.firstName} ${f.lastName}`.trim().toLowerCase();
    return mergePatients(data.patients, dupServer.rows)
      .filter((p) => name.length > 3 && patientName(p).toLowerCase() === name && (!age || !p.age || Math.abs(p.age - age) <= 1))
      .slice(0, 3);
  }, [data.patients, dupServer.rows, f.firstName, f.lastName, age, e]);
  // a new patient only: an edit keeps or changes its own mobile, and the server refuses a move onto a full mobile
  const family = useFamilyOnMobile(f.phone, data.patients, !e);

  const [busy, setBusy] = useState(false);
  const invalid = !f.firstName.trim() ? 'First name is required' : !f.lastName.trim() ? 'Last name is required' : !f.gender ? 'Choose a gender' : !f.dob && !f.age ? 'Enter a date of birth or age' : digits.length < 10 ? 'Enter a 10-digit mobile number' : familyFullReason(family);

  const save = async (next: 'token' | 'book' | null) => {
    if (invalid) return notify(invalid, 'error');
    const payer = f.payer === 'Self pay' ? 'Self pay' : `${f.payer}${f.policy.trim() ? ` · ${f.policy.trim()}` : ''}`;
    const p: SharedPatient = {
      ...(e || { visitsCount: 0, outstandingDue: 0, recentVisits: [] }),
      uhid: e?.uhid || '',
      firstName: f.firstName.trim(),
      lastName: f.lastName.trim(),
      phone: f.phone.trim(),
      dob: f.dob,
      age,
      gender: f.gender,
      bloodGroup: f.blood === 'Unknown' ? '' : f.blood,
      idType: f.idType,
      idNumber: f.idNumber.trim(),
      emergencyContact: f.emergency.trim(),
      insurance: payer,
      allergies: f.allergies.split(',').map((x) => x.trim()).filter(Boolean),
      chronicConditions: f.chronic.split(',').map((x) => x.trim()).filter(Boolean),
    } as SharedPatient;
    if (e) {
      if (!opdActions.server()) {
        patientJourneyService.registerPatient(p);   // demo sign-in: an edit of this browser's copy
        return onSaved(p, next);
      }
      // an edit of this known UHID is saved on the server first; a refusal keeps the form open with what was typed
      setBusy(true);
      try {
        await patientJourneyService.updatePatient(p);
        onSaved(p, next);
      } catch (err) {
        notify(saveError(err, 'patient'), 'error');
        setBusy(false);
      }
      return;
    }
    // R10: a new patient gets the server's UHID; nothing is kept here unless it answered
    setBusy(true);
    try {
      onSaved(await patientJourneyService.createPatient(p), next);
    } catch (err) {
      notify(createPatientError(err), 'error');
      setBusy(false);
    }
  };

  return (
    <HmsModal
      title={e ? `Edit ${patientName(e)}` : 'Register a new patient'}
      description={e ? `${e.uhid} · changes update the patient master for every desk.` : 'Creates the UHID used by every desk. Only name, gender, age and mobile are required.'}
      onClose={onClose}
      width={760}
      footer={
        <>
          <HmsButton onClick={onClose}>Cancel</HmsButton>
          {e ? (
            <HmsButton variant="primary" icon={Save} onClick={() => save(null)} disabled={busy}>
              {busy ? 'Saving…' : 'Save changes'}
            </HmsButton>
          ) : (
            <>
              <HmsButton onClick={() => save('book')} disabled={busy}>Register & book</HmsButton>
              <HmsButton variant="primary" icon={Ticket} onClick={() => save('token')} disabled={busy}>
                {busy ? 'Registering…' : 'Register & issue token'}
              </HmsButton>
            </>
          )}
        </>
      }
    >
      <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
        {dupes.length > 0 && (
          <HmsNotice tone="amber">
            Same name and age: {dupes.map((d) => `${patientName(d)} (${d.uhid})`).join('; ')}. If it is the same person, use the existing record.
          </HmsNotice>
        )}
        <MobileFamilyNotice family={family} onUse={onUseExisting} />
        {dupes.length > 0 && onUseExisting && (
          <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
            {dupes.map((d) => (
              <HmsButton key={d.uhid} size="sm" onClick={() => onUseExisting(d)}>
                Use {patientName(d)} · {d.uhid}
              </HmsButton>
            ))}
          </div>
        )}
        <HmsSection title="Patient" padded>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: '16px' }}>
            <HmsField label="First name" htmlFor="rp-first" required>
              <input id="rp-first" autoFocus style={INPUT} value={f.firstName} onChange={set('firstName')} />
            </HmsField>
            <HmsField label="Last name" htmlFor="rp-last" required>
              <input id="rp-last" style={INPUT} value={f.lastName} onChange={set('lastName')} />
            </HmsField>
            <HmsField label="Gender" htmlFor="rp-gender" required>
              <select id="rp-gender" style={INPUT} value={f.gender} onChange={set('gender')}>
                <option value="">Choose…</option>
                <option value="MALE">Male</option>
                <option value="FEMALE">Female</option>
                <option value="OTHER">Other</option>
              </select>
            </HmsField>
            <HmsField label="Date of birth" htmlFor="rp-dob" hint={f.dob ? (age === null ? AGE_NOT_KNOWN : `Age ${age}`) : 'Or enter the age'}>
              <input id="rp-dob" type="date" max={todayIso()} style={INPUT} value={f.dob} onChange={set('dob')} />
            </HmsField>
            <HmsField label="Age (years)" htmlFor="rp-age">
              <input id="rp-age" style={INPUT} inputMode="numeric" value={f.dob ? (age === null ? '' : String(age)) : f.age} disabled={!!f.dob} onChange={set('age')} />
            </HmsField>
            <HmsField label="Blood group" htmlFor="rp-blood">
              <select id="rp-blood" style={INPUT} value={f.blood} onChange={set('blood')}>
                {BLOOD.map((b) => (
                  <option key={b}>{b}</option>
                ))}
              </select>
            </HmsField>
          </div>
        </HmsSection>
        <HmsSection title="Contact & identity" padded>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: '16px' }}>
            <HmsField label="Mobile" htmlFor="rp-phone" required>
              <input id="rp-phone" style={INPUT} inputMode="tel" value={f.phone} onChange={set('phone')} placeholder="10-digit mobile" />
            </HmsField>
            <HmsField label="ID type" htmlFor="rp-idt">
              <select id="rp-idt" style={INPUT} value={f.idType} onChange={set('idType')}>
                {ID_TYPES.map((x) => (
                  <option key={x}>{x}</option>
                ))}
              </select>
            </HmsField>
            <HmsField label="ID number" htmlFor="rp-idn">
              <input id="rp-idn" style={INPUT} value={f.idNumber} onChange={set('idNumber')} />
            </HmsField>
            <div style={{ gridColumn: 'span 3' }}>
              <HmsField label="Emergency contact" htmlFor="rp-emg" hint="Name, relation and phone">
                <input id="rp-emg" style={INPUT} value={f.emergency} onChange={set('emergency')} />
              </HmsField>
            </div>
          </div>
        </HmsSection>
        <HmsSection title="Payer & medical alerts" padded>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: '16px' }}>
            <HmsField label="Payer" htmlFor="rp-payer">
              <select id="rp-payer" style={INPUT} value={f.payer} onChange={set('payer')}>
                {PAYERS.map((x) => (
                  <option key={x}>{x}</option>
                ))}
              </select>
            </HmsField>
            <HmsField label="Policy / member / scheme no." htmlFor="rp-pol">
              <input id="rp-pol" style={INPUT} value={f.policy} disabled={f.payer === 'Self pay'} onChange={set('policy')} />
            </HmsField>
            <HmsField label="Allergies" htmlFor="rp-all" hint="Comma separated — shown on every desk">
              <input id="rp-all" style={INPUT} value={f.allergies} onChange={set('allergies')} />
            </HmsField>
            <HmsField label="Long-term conditions" htmlFor="rp-chr" hint="Comma separated">
              <input id="rp-chr" style={INPUT} value={f.chronic} onChange={set('chronic')} />
            </HmsField>
          </div>
        </HmsSection>
        {invalid && <span style={{ fontSize: '12px', color: '#b45309' }}>{invalid}</span>}
      </div>
    </HmsModal>
  );
};

/* ---------------- walk-in token ---------------- */

export const WalkInModal: React.FC<{
  data: ReceptionData;
  presetUhid?: string;
  presetDoctor?: string;
  onClose: () => void;
  onRegister: () => void;
  onIssued: (t: SharedQueueToken) => void;
  notify: Notify;
  /** new look: switch this visit to a booking, keeping the patient and doctor */
  onSwitch?: (keep: { uhid?: string; doctor?: string }) => void;
}> = ({ data, presetUhid, presetDoctor, onClose, onRegister, onIssued, notify, onSwitch }) => {
  const { format } = useCurrency();
  const [uhid, setUhid] = useState(presetUhid || '');
  const [doctorId, setDoctorId] = useState(() => data.doctors.find((d) => sameDoctor(d.name, presetDoctor))?.id || '');
  const [kind, setKind] = useState<VisitKind>('WALK_IN');
  const [urgent, setUrgent] = useState(false);
  const [complaint, setComplaint] = useState('');
  const [payNow, setPayNow] = useState(true);
  const [mode, setMode] = useState('');   // D9b: how the patient paid is chosen, never assumed
  const v2 = useUiPrefs().theme === 'v2';
  const [showReason, setShowReason] = useState(false);
  const p = data.patients.find((x) => x.uhid === uhid);
  const doc = data.doctors.find((d) => d.id === doctorId);
  // doctor-access Phase 3B: a doctor who works in more than one clinic is asked which one; the server prices the visit
  // from that clinic's fee (a doctor with one clinic gets it without asking)
  const [serverDocs, setServerDocs] = useState<ServerDoctor[]>([]);
  useEffect(() => { api.get<{ doctors: ServerDoctor[] }>('/opd/doctors/').then((r) => setServerDocs(r.data.doctors || [])).catch(() => setServerDocs([])); }, []);
  const clinicsOf = doc ? (serverDocs.find((d) => d.staffRef === doc.id || d.id === doc.id || sameDoctor(d.name, doc.name))?.clinics || []) : [];
  const [clinic, setClinic] = useState('');
  useEffect(() => { setClinic(''); }, [doctorId]);
  const chosen = clinicsOf.find((c) => c.code === clinic);
  const base = feeFor(doc, kind, data, isFirstVisit(p, data));
  const local = chosen && kind === 'WALK_IN' ? { ...base, consult: chosen.fee, total: chosen.fee + base.triage + base.reg } : base;
  // signed in: the server prices the token and says whether a follow-up is allowed (the local figures are only a fallback)
  const [quote, setQuote] = useState<FeeQuote | null>(null);
  const [quoteError, setQuoteError] = useState('');
  useEffect(() => {
    setQuote(null);
    setQuoteError('');
    const docId = doc?.id, docName = doc?.name;
    if (!opdActions.server() || !docId) return;
    let live = true;
    api.get<FeeQuote>('/opd/fee-quote/', { params: { uhid: p?.uhid, doctor: docId, doctor_name: docName, clinic: clinic || undefined, visit_type: kind } })
      .then((r) => live && setQuote(r.data))
      .catch((e) => live && setQuoteError(String(e?.response?.data?.detail || e?.response?.data?.error || 'The fee could not be priced.')));
    return () => { live = false; };
  }, [p?.uhid, doc?.id, doc?.name, clinic, kind]); // eslint-disable-line react-hooks/exhaustive-deps
  const lineOf = (code: string) => quote?.lines.find((l) => l.code === code)?.amount || 0;
  const fee = quote ? { consult: lineOf('CONSULT'), triage: lineOf('TRIAGE'), reg: lineOf('REGISTRATION'), total: quote.total } : local;
  const followUpOff = !!quote && !quote.followUp.allowed;
  const active = p ? data.queue.find((t) => t.uhid === p.uhid && !isDone(t) && !isCancelled(t)) : undefined;
  const shiftClosed = data.session.status !== 'OPEN';
  /** Step 3 L6 (9 Dec 2026): money is taken at the desk only into an open counter shift (the server refuses it too). */
  const canCollect = !shiftClosed;
  // Department policies and doctor limits set by the OPD admin
  const cfg = getDepartmentWorkspaceById(OPD_DEPT).config;
  const walkInOff = cfg.isWalkInAllowed === false && kind !== 'EMERGENCY';
  const isToday = (t: SharedQueueToken) => {
    const d = issuedAt(t);
    return !d || d.toDateString() === new Date().toDateString();
  };
  const todayTokens = data.queue.filter((t) => isToday(t) && !isCancelled(t));
  const overDept = !!cfg.dailyCapacity && todayTokens.length >= cfg.dailyCapacity;
  const docCap = doc ? getDepartmentDoctors(OPD_DEPT).find((r) => r.id === doc.id || sameDoctor(r.fullName, doc.name))?.patientCapacityPerDay || 0 : 0;
  const docCount = doc ? todayTokens.filter((t) => sameDoctor(t.doctor, doc.name)).length : 0;
  const docAway = doc ? patientJourneyService.getDoctorBlocks().find((b) => b.date === todayIso() && b.allDay && sameDoctor(b.doctor, doc.name)) : undefined;

  const issue = () => {
    if (walkInOff) return notify('Walk-in tokens are switched off by the OPD admin — book an appointment instead', 'error');
    if (!p) return notify('Choose the patient first', 'error');
    if (!doc) return notify('Choose the doctor', 'error');
    if (clinicsOf.length > 1 && !clinic) return notify(`${doc.name} works in ${clinicsOf.length} clinics: choose which one`, 'error');
    if (active) return notify(`${patientName(p)} already holds token ${tokenLabel(active.token)} today`, 'error');
    if (kind === 'FOLLOW_UP' && followUpOff) return notify(quote!.followUp.reason, 'error');
    if (payNow && canCollect && fee.total > 0 && !mode) return notify('Choose how the patient paid.', 'error');
    const no = nextTokenNo();
    const now = new Date().getTime();
    const t: SharedQueueToken = {
      id: `tok-${now}`,
      token: no,
      aptNo: `APT-${todayIso().replace(/-/g, '')}-${String(no).padStart(4, '0')}`,
      uhid: p.uhid,
      patient: patientName(p),
      age: p.age,
      gender: String(p.gender),
      bloodGroup: p.bloodGroup,
      phone: p.phone,
      doctor: `${doc.name} (${doc.specialty})`,
      room: doc.room ? `${doc.room.name || doc.room.roomNumber}` : 'Chamber not assigned',
      time: nowTime(),
      type: kind,
      status: kind === 'EMERGENCY' ? 'EMERGENCY' : 'WAITING',
      priority: kind === 'EMERGENCY' ? 'EMERGENCY' : urgent ? 'URGENT' : 'NORMAL',
      feePaid: false,
      totalFee: fee.total,
      paymentMode: 'UNPAID',
      callingStatus: 'IDLE',
      waitingStartTime: new Date(now).toISOString(),
      allergies: p.allergies || [],
      chronicConditions: p.chronicConditions || [],
      triageNotes: complaint.trim() || undefined,
    };
    const paying = payNow && canCollect && fee.total > 0;
    if (opdActions.server()) {
      // The server numbers the token and the receipt, records a desk fee with it and stages the cashier charge otherwise
      void opdActions.issue(t, { doctorRef: doc.id, payNow: paying, mode, clinic: clinic || undefined }).then((issued) => {
        if (!issued) return;
        onIssued({ ...issued, feePaid: paying, paymentMode: paying ? mode : 'UNPAID' });
      });
      return;
    }
    patientJourneyService.addQueueToken(t);
    if (paying) void recordDeskPayment(t, mode, fee.total);
    onIssued({ ...t, feePaid: paying, paymentMode: paying ? mode : 'UNPAID' });
  };

  return (
    <HmsModal
      title={v2 ? 'New visit' : 'Issue a walk-in token'}
      description={v2 ? undefined : 'Puts the patient in today’s OPD queue for the chosen doctor. The consultation charge reaches the cashier automatically.'}
      onClose={onClose}
      width={v2 ? 660 : 720}
      footer={
        <>
          <HmsButton onClick={onClose}>Cancel</HmsButton>
          <HmsButton variant="primary" icon={Ticket} onClick={issue} disabled={!p || !doc || !!active || walkInOff || (kind === 'FOLLOW_UP' && followUpOff)}>
            {v2 ? 'Create token' : 'Issue token'}{payNow && canCollect && fee.total > 0 ? ` · collect ${format(fee.total)}` : ''}
          </HmsButton>
        </>
      }
    >
      <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
        {v2 && onSwitch && <VisitWhen value="now" onChange={(w) => w === 'later' && onSwitch({ uhid: uhid || undefined, doctor: doc?.name })} />}
        {walkInOff && <HmsNotice tone="red">Walk-in tokens are switched off by the OPD admin. Book an appointment, or choose Emergency for an emergency.</HmsNotice>}
        {overDept && <HmsNotice tone="amber">OPD has reached today's capacity of {cfg.dailyCapacity} patients ({todayTokens.length} tokens). Issue only if the patient cannot come another day.</HmsNotice>}
        {docAway && <HmsNotice tone="red">{doc?.name} is marked unavailable today ({docAway.reason}). Choose another doctor.</HmsNotice>}
        {!docAway && docCap > 0 && docCount >= docCap && <HmsNotice tone="amber">{doc?.name} already has {docCount} patients today (capacity {docCap}).</HmsNotice>}
        {shiftClosed && <HmsNotice tone="amber">Your counter shift is closed, so no money is taken here: the token goes out unpaid and the cashier collects the fee. Open your shift to take money at the desk.</HmsNotice>}
        {!data.doctors.length && <HmsNotice tone="red">No OPD doctors are set up. Department Admin adds doctors and their fees under the OPD tariff.</HmsNotice>}
        <HmsField label="Patient" htmlFor="wk-patient" required>
          <PatientPicker id="wk-patient" patients={data.patients} value={uhid} onChange={setUhid} onRegister={onRegister} quick={v2 ? { notify } : undefined} />
        </HmsField>
        {active && <HmsNotice tone="amber">{patientName(p!)} already has token {tokenLabel(active.token)} ({active.status.toLowerCase().replace(/_/g, ' ')}) with {active.doctor}. Reassign it from the queue instead.</HmsNotice>}
        {v2 ? (
          <>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: '12px' }}>
            <HmsField label="Doctor" htmlFor="wk-doc" required>
              <select id="wk-doc" style={INPUT} value={doctorId} onChange={(ev) => setDoctorId(ev.target.value)}>
                <option value="" disabled>Choose a doctor…</option>
                {data.doctors.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name} · {d.specialty}
                    {d.room ? ` · ${d.room.roomNumber}` : ''}
                  </option>
                ))}
              </select>
            </HmsField>
            {clinicsOf.length > 1 && (
              <HmsField label="Clinic" htmlFor="wk-clinic" required hint="This doctor works in more than one clinic; the fee is that clinic's.">
                <select id="wk-clinic" style={INPUT} value={clinic} onChange={(ev) => setClinic(ev.target.value)}>
                  <option value="" disabled>Choose the clinic…</option>
                  {clinicsOf.map((c) => <option key={c.code} value={c.code}>{c.name} · {format(c.fee)}</option>)}
                </select>
              </HmsField>
            )}
            </div>
            <HmsField label="Visit type">
              <HmsChoiceChips label="Visit type" value={kind} onChange={(k) => setKind(k as VisitKind)}
                items={[{ key: 'WALK_IN', label: 'New consultation' }, { key: 'FOLLOW_UP', label: 'Follow-up', disabled: followUpOff, hint: followUpOff ? 'No earlier visit with this doctor' : undefined }, { key: 'EMERGENCY', label: 'Emergency (seen first)' }]} />
            </HmsField>
            {kind === 'FOLLOW_UP' && followUpOff && <HmsNotice tone="amber">{quote!.followUp.reason} {quote!.followUp.detail}</HmsNotice>}
            {quoteError && <HmsNotice tone="red">{quoteError}</HmsNotice>}
            {kind !== 'EMERGENCY' && <HmsToggle checked={urgent} onChange={setUrgent} label="Priority (elderly, pregnant, disabled, very unwell)" showLabel />}
            {showReason || complaint ? (
              <HmsField label="Reason for visit" htmlFor="wk-reason" hint="Passed to triage and the doctor">
                <input id="wk-reason" autoFocus={showReason} style={INPUT} value={complaint} onChange={(ev) => setComplaint(ev.target.value)} placeholder="e.g. fever for 3 days" />
              </HmsField>
            ) : (
              <button type="button" onClick={() => setShowReason(true)} style={{ alignSelf: 'flex-start', background: 'none', border: 'none', padding: 0, color: T.primary, fontWeight: 600, cursor: 'pointer', fontSize: T['fs-sm'] }}>
                + Add a reason for the visit
              </button>
            )}
            <div style={{ display: 'flex', alignItems: 'center', gap: '16px', flexWrap: 'wrap', padding: '12px 14px', borderRadius: T['r-md'], background: T['surface-subtle'], border: `1px solid ${T['border-card']}` }}>
              <div style={{ minWidth: 0 }}>
                <div style={{ fontWeight: 700, color: T.text }}>Fee {format(fee.total)}</div>
                <div style={{ fontSize: T['fs-xs'], color: T['text-secondary'] }}>
                  {kind === 'FOLLOW_UP' ? 'Follow-up' : 'Consultation'} {format(fee.consult)}{fee.triage > 0 ? ` · triage ${format(fee.triage)}` : ''}{fee.reg > 0 ? ` · registration ${format(fee.reg)}` : ''}
                </div>
              </div>
              <span style={{ flex: 1 }} />
              <HmsToggle checked={payNow && canCollect} onChange={setPayNow} disabled={!canCollect} label="Collect now" showLabel />
              {payNow && canCollect && (
                <HmsChoiceChips label="Payment mode" value={mode} onChange={setMode} items={[{ key: 'CASH', label: 'Cash' }, { key: 'UPI', label: 'UPI' }, { key: 'CARD', label: 'Card' }]} />
              )}
            </div>
          </>
        ) : (
          <>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: '16px' }}>
          <HmsField label="Doctor" htmlFor="wk-doc" required>
            <select id="wk-doc" style={INPUT} value={doctorId} onChange={(ev) => setDoctorId(ev.target.value)}>
              <option value="" disabled>Choose a doctor…</option>
              {data.doctors.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name} · {d.specialty}
                  {d.room ? ` · ${d.room.roomNumber}` : ''}
                </option>
              ))}
            </select>
          </HmsField>
          {clinicsOf.length > 1 && (
            <HmsField label="Clinic" htmlFor="wk-clinic" required hint="This doctor works in more than one clinic; the fee is that clinic's.">
              <select id="wk-clinic" style={INPUT} value={clinic} onChange={(ev) => setClinic(ev.target.value)}>
                <option value="" disabled>Choose the clinic…</option>
                {clinicsOf.map((c) => <option key={c.code} value={c.code}>{c.name} · {format(c.fee)}</option>)}
              </select>
            </HmsField>
          )}
          <HmsField label="Visit type" htmlFor="wk-kind">
            <select id="wk-kind" style={INPUT} value={kind} onChange={(ev) => setKind(ev.target.value as VisitKind)}>
              <option value="WALK_IN">New consultation</option>
              <option value="FOLLOW_UP" disabled={followUpOff}>Follow-up{followUpOff ? ' (no earlier visit)' : ''}</option>
              <option value="EMERGENCY">Emergency (seen first)</option>
            </select>
          </HmsField>
          <div style={{ gridColumn: 'span 2' }}>
            <HmsField label="Reason for visit" htmlFor="wk-reason" hint="Optional — passed to triage and the doctor">
              <input id="wk-reason" style={INPUT} value={complaint} onChange={(ev) => setComplaint(ev.target.value)} placeholder="e.g. fever for 3 days" />
            </HmsField>
          </div>
        </div>
        {kind === 'FOLLOW_UP' && followUpOff && <HmsNotice tone="amber">{quote!.followUp.reason} {quote!.followUp.detail}</HmsNotice>}
        {quoteError && <HmsNotice tone="red">{quoteError}</HmsNotice>}
        {kind !== 'EMERGENCY' && <HmsToggle checked={urgent} onChange={setUrgent} label="Priority (elderly, pregnant, disabled, very unwell)" showLabel />}
        <HmsSection title="Fee">
          <HmsRow label={kind === 'FOLLOW_UP' ? 'Follow-up consultation' : 'Consultation'} value={format(fee.consult)} hint={doc ? doc.name : '—'} />
          {fee.triage > 0 && <HmsRow label="Triage & vitals" value={format(fee.triage)} />}
          {fee.reg > 0 && <HmsRow label="Registration (first visit)" value={format(fee.reg)} />}
          <HmsRow label={<strong>Total</strong>} value={<strong>{format(fee.total)}</strong>} last />
        </HmsSection>
        <div style={{ display: 'flex', gap: '24px', alignItems: 'flex-end', flexWrap: 'wrap' }}>
          <HmsToggle checked={payNow && canCollect} onChange={setPayNow} disabled={!canCollect} label="Collect the fee now at the desk" showLabel />
          {payNow && canCollect && (
            <HmsField label="Payment mode" htmlFor="wk-mode">
              <select id="wk-mode" style={{ ...INPUT, width: '160px' }} value={mode} onChange={(ev) => setMode(ev.target.value)}>
                <option value="">Choose…</option>
                <option value="CASH">Cash</option>
                <option value="UPI">UPI</option>
                <option value="CARD">Card</option>
              </select>
            </HmsField>
          )}
        </div>
          </>
        )}
      </div>
    </HmsModal>
  );
};

/* ---------------- book / reschedule appointment ---------------- */

export const BookingModal: React.FC<{
  data: ReceptionData;
  preset?: { uhid?: string; doctor?: string; date?: string; followUpId?: string; visitType?: SharedAppointment['visitType'] };
  existing?: SharedAppointment | null;
  bookedBy: string;
  onClose: () => void;
  onRegister: () => void;
  onBooked: (a: SharedAppointment) => void;
  notify: Notify;
  /** new look: switch this visit to a walk-in token now, keeping the patient and doctor */
  onSwitch?: (keep: { uhid?: string; doctor?: string }) => void;
}> = ({ data, preset, existing, bookedBy, onClose, onRegister, onBooked, notify, onSwitch }) => {
  const { format } = useCurrency();
  const v2 = useUiPrefs().theme === 'v2';
  const [uhid, setUhid] = useState(existing?.uhid || preset?.uhid || '');
  const [doctorId, setDoctorId] = useState(() => data.doctors.find((d) => sameDoctor(d.name, existing?.doctor || preset?.doctor))?.id || '');
  const [date, setDate] = useState(existing?.date || (preset?.date && preset.date >= todayIso() ? preset.date : todayIso()));
  const [slot, setSlot] = useState(existing?.slot || '');
  const [visitType, setVisitType] = useState<SharedAppointment['visitType']>(existing?.visitType || preset?.visitType || 'NEW');
  const [notes, setNotes] = useState(existing?.notes || '');
  const p = data.patients.find((x) => x.uhid === uhid);
  const doc = data.doctors.find((d) => d.id === doctorId);
  const fee = !doc ? 0 : visitType === 'FOLLOW_UP' ? doc.followUpFee : doc.fee;

  const taken = useMemo(() => {
    const m = new Map<string, string>();
    if (!doc) return m;
    data.appointments.filter((a) => a.date === date && a.id !== existing?.id && (a.status === 'BOOKED' || a.status === 'CHECKED_IN') && sameDoctor(a.doctor, doc.name)).forEach((a) => m.set(a.slot, a.patient));
    if (date === todayIso()) data.queue.filter((t) => sameDoctor(t.doctor, doc.name) && !isCancelled(t) && t.type !== 'WALK_IN').forEach((t) => m.set(t.time, t.patient));
    return m;
  }, [data.appointments, data.queue, date, doc, existing?.id]);
  const nowMin = new Date().getHours() * 60 + new Date().getMinutes();
  const past = (s: string) => date === todayIso() && (slotMinutes(s) ?? 0) <= nowMin;
  const clash = p ? data.appointments.find((a) => a.uhid === p.uhid && a.date === date && a.id !== existing?.id && a.status === 'BOOKED') : undefined;

  const book = () => {
    if (!p || !doc || !slot) return notify('Choose patient, doctor and slot', 'error');
    if (taken.has(slot)) return notify(`${slot} is already taken`, 'error');
    if (blockFor(doc.name, date, slot)) return notify(`${doc.name} is not available at ${slot}`, 'error');
    const a: SharedAppointment = {
      ...(existing || {}),
      id: existing?.id || `appt-${Date.now()}`,
      ref: existing?.ref || `APT-${date.replace(/-/g, '')}-${String(data.appointments.filter((x) => x.date === date).length + 1).padStart(3, '0')}`,
      date,
      slot,
      uhid: p.uhid,
      patient: patientName(p),
      phone: p.phone,
      age: p.age,
      gender: String(p.gender),
      doctor: doc.name,
      specialty: doc.specialty,
      room: doc.room ? doc.room.roomNumber : '',
      visitType,
      fee,
      status: 'BOOKED',
      followUpId: existing?.followUpId || preset?.followUpId,
      notes: notes.trim() || undefined,
      bookedBy: existing?.bookedBy || bookedBy,
      bookedAt: existing?.bookedAt || new Date().toISOString(),
    } as SharedAppointment;
    void opdActions.book(a, doc.id, existing?.id).then((saved) => saved && onBooked(saved));
  };

  return (
    <HmsModal
      title={v2 && !existing ? 'New visit' : existing ? `Reschedule ${existing.ref}` : 'Book an appointment'}
      description={v2 ? undefined : 'Reserve a slot with an OPD doctor. The patient checks in on arrival and gets a token then.'}
      onClose={onClose}
      width={v2 ? 660 : 780}
      footer={
        <>
          <HmsButton onClick={onClose}>Cancel</HmsButton>
          <HmsButton variant="primary" icon={CalendarPlus} onClick={book} disabled={!p || !doc || !slot}>
            {existing ? 'Save new time' : 'Book'}
            {slot ? ` · ${v2 ? `${fmtDate(date)}, ` : ''}${slot}` : ''}
          </HmsButton>
        </>
      }
    >
      <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
        {v2 && !existing && onSwitch && <VisitWhen value="later" onChange={(w) => w === 'now' && onSwitch({ uhid: uhid || undefined, doctor: data.doctors.find((d) => d.id === doctorId)?.name })} />}
        {!existing && (
          <HmsField label="Patient" htmlFor="bk-patient" required>
            <PatientPicker id="bk-patient" patients={data.patients} value={uhid} onChange={setUhid} onRegister={onRegister} quick={v2 ? { notify } : undefined} />
          </HmsField>
        )}
        <div style={{ display: 'grid', gridTemplateColumns: v2 ? 'minmax(0, 2fr) minmax(0, 1fr)' : 'minmax(0, 2fr) minmax(0, 1fr) minmax(0, 1fr)', gap: '16px' }}>
          <HmsField label="Doctor" htmlFor="bk-doc" required>
            <select id="bk-doc" style={INPUT} value={doctorId} onChange={(ev) => { setDoctorId(ev.target.value); setSlot(''); }}>
              <option value="" disabled>Choose a doctor…</option>
              {data.doctors.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name} · {d.specialty}
                </option>
              ))}
            </select>
          </HmsField>
          <HmsField label="Date" htmlFor="bk-date" required>
            <input id="bk-date" type="date" min={todayIso()} style={INPUT} value={date} onChange={(ev) => { setDate(ev.target.value || todayIso()); setSlot(''); }} />
          </HmsField>
          {!v2 && (
            <HmsField label="Visit" htmlFor="bk-type">
              <select id="bk-type" style={INPUT} value={visitType} onChange={(ev) => setVisitType(ev.target.value as SharedAppointment['visitType'])}>
                <option value="NEW">New consultation</option>
                <option value="FOLLOW_UP">Follow-up</option>
                <option value="SECOND_OPINION">Second opinion</option>
              </select>
            </HmsField>
          )}
        </div>
        {v2 && (
          <HmsField label="Visit type">
            <HmsChoiceChips label="Visit type" value={visitType} onChange={(k) => setVisitType(k as SharedAppointment['visitType'])}
              items={[{ key: 'NEW', label: 'New consultation' }, { key: 'FOLLOW_UP', label: 'Follow-up' }, { key: 'SECOND_OPINION', label: 'Second opinion' }]} />
          </HmsField>
        )}
        {clash && <HmsNotice tone="amber">{clash.patient} already has {clash.ref} at {clash.slot} on {fmtDate(clash.date)}.</HmsNotice>}
        <HmsSection title={`Slots · ${fmtDate(date)} · ${SLOTS.filter((s) => !taken.has(s) && !past(s) && !(doc && blockFor(doc.name, date, s))).length} free`} padded>
          <div role="radiogroup" aria-label="Appointment slot" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(92px, 1fr))', gap: '8px' }}>
            {SLOTS.map((s) => {
              const who = taken.get(s);
              const blk = doc ? blockFor(doc.name, date, s) : undefined;
              const off = !!who || past(s) || !!blk;
              const on = slot === s;
              return (
                <button
                  key={s}
                  type="button"
                  role="radio"
                  aria-checked={on}
                  disabled={off}
                  title={who ? `Booked · ${who}` : blk ? `Doctor not available · ${blk.reason}` : past(s) ? 'Already passed' : `Book ${s}`}
                  onClick={() => setSlot(s)}
                  style={{ height: '36px', borderRadius: '8px', fontSize: '13px', fontWeight: 600, cursor: off ? 'not-allowed' : 'pointer', border: `1px solid ${on ? HMS.primary : HMS.border}`, background: on ? HMS.primary : off ? HMS.subtle : '#ffffff', color: on ? '#ffffff' : off ? HMS.textMuted : HMS.text, textDecoration: who ? 'line-through' : 'none' }}
                >
                  {s}
                </button>
              );
            })}
          </div>
        </HmsSection>
        <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 2fr) minmax(0, 1fr)', gap: '16px', alignItems: 'end' }}>
          <HmsField label="Note" htmlFor="bk-note" hint="Optional — e.g. bring previous reports">
            <input id="bk-note" style={INPUT} value={notes} onChange={(ev) => setNotes(ev.target.value)} />
          </HmsField>
          <div style={{ fontSize: '14px', color: HMS.label, paddingBottom: '10px' }}>
            Consultation fee <strong>{format(fee)}</strong>
          </div>
        </div>
      </div>
    </HmsModal>
  );
};

/* ---------------- collect fee ---------------- */

export const CollectFeeModal: React.FC<{ token: SharedQueueToken; data: ReceptionData; onClose: () => void; onPaid: (invNo: string, mode: string) => void }> = ({ token, data, onClose, onPaid }) => {
  const { format } = useCurrency();
  const [mode, setMode] = useState('');   // D9b: how the patient paid is chosen, never assumed
  const [modeError, setModeError] = useState('');
  const [tendered, setTendered] = useState('');
  const total = token.totalFee || 0;
  const change = mode === 'CASH' && Number(tendered) > total ? Number(tendered) - total : 0;
  const shiftClosed = data.session.status !== 'OPEN';
  return (
    <HmsModal
      title={`Collect ${format(total)} · token ${tokenLabel(token.token)}`}
      description={`${token.patient} · ${token.doctor}`}
      onClose={onClose}
      footer={
        <>
          <HmsButton onClick={onClose}>Cancel</HmsButton>
          <HmsButton variant="primary" icon={Banknote} disabled={shiftClosed || (mode === 'CASH' && tendered !== '' && Number(tendered) < total)} onClick={() => (mode ? void recordDeskPayment(token, mode, total).then((receipt) => receipt !== null && onPaid(receipt, mode)) : setModeError('Choose how the patient paid.'))}>
            Mark paid
          </HmsButton>
        </>
      }
    >
      <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
        {shiftClosed && <HmsNotice tone="red">Open your counter shift before taking money.</HmsNotice>}
        {modeError && !mode && <HmsNotice tone="red">{modeError}</HmsNotice>}
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: '16px' }}>
          <HmsField label="Payment mode" htmlFor="cf-mode">
            <select id="cf-mode" autoFocus style={INPUT} value={mode} onChange={(e) => setMode(e.target.value)}>
              <option value="">Choose…</option>
              <option value="CASH">Cash</option>
              <option value="UPI">UPI</option>
              <option value="CARD">Card</option>
            </select>
          </HmsField>
          {mode === 'CASH' && (
            <HmsField label="Cash received" htmlFor="cf-tend" hint={change ? `Return ${format(change)}` : 'Optional — shows the change'}>
              <input id="cf-tend" style={INPUT} inputMode="decimal" value={tendered} onChange={(e) => setTendered(e.target.value)} />
            </HmsField>
          )}
        </div>
        <HmsNotice tone="blue">The payment is recorded on the patient’s visit and sent to Billing, so the cashier will not collect it again.</HmsNotice>
      </div>
    </HmsModal>
  );
};

/* ---------------- reassign doctor ---------------- */

export const ReassignModal: React.FC<{ token: SharedQueueToken; data: ReceptionData; onClose: () => void; onDone: (doc: DeskDoctor) => void }> = ({ token, data, onClose, onDone }) => {
  const others = data.doctors.filter((d) => !sameDoctor(d.name, token.doctor));
  const [doctorId, setDoctorId] = useState(others[0]?.id || '');
  const doc = data.doctors.find((d) => d.id === doctorId);
  const load = (d: DeskDoctor) => data.queue.filter((t) => sameDoctor(t.doctor, d.name) && isWaiting(t)).length;
  return (
    <HmsModal
      title={`Move token ${tokenLabel(token.token)} to another doctor`}
      description={`${token.patient} · now with ${token.doctor}`}
      onClose={onClose}
      footer={
        <>
          <HmsButton onClick={onClose}>Cancel</HmsButton>
          <HmsButton
            variant="primary"
            icon={Shuffle}
            disabled={!doc}
            onClick={() => {
              if (!doc) return;
              const room = doc.room ? doc.room.name || doc.room.roomNumber : 'Chamber not assigned';
              void opdActions.reassign(token, doc.id, `${doc.name} (${doc.specialty})`, room).then((done) => done && onDone(doc));
            }}
          >
            Move
          </HmsButton>
        </>
      }
    >
      <HmsField label="New doctor" htmlFor="ra-doc">
        <select id="ra-doc" autoFocus style={INPUT} value={doctorId} onChange={(e) => setDoctorId(e.target.value)}>
          {others.map((d) => (
            <option key={d.id} value={d.id}>
              {d.name} · {d.specialty} · {load(d)} waiting
            </option>
          ))}
        </select>
      </HmsField>
      {token.feePaid && doc && <p style={{ fontSize: '13px', color: HMS.label, margin: '12px 0 0' }}>The fee already paid stays on the visit; ask Billing to adjust if the new doctor’s fee differs.</p>}
    </HmsModal>
  );
};

/* ---------------- shift open / close ---------------- */

// The counter shift is the server's (integration D2): open on a server counter, close with a count that billing signs off.
export const ShiftModal: React.FC<{
  mode: 'open' | 'close';
  data: ReceptionData;
  userName: string;
  expected: { cash: number; upi: number; card: number };
  onClose: () => void;
  onDone: (s: DailyCounterSession) => void;
}> = ({ mode, data, expected, onClose, onDone }) => {
  const { format } = useCurrency();
  const s = data.session;
  const server = data.counter.summary;
  const [counter, setCounter] = useState('');
  const [float, setFloat] = useState('');
  const [counted, setCounted] = useState('');
  const [handedTo, setHandedTo] = useState('');
  const [notes, setNotes] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const { reload } = data;
  // Closing is checked against the server's figures, so take a fresh copy when the pop-up opens
  useEffect(() => {
    if (mode === 'close') refreshCounterShift().then(reload);
  }, [mode, reload]);

  const free = data.counter.counters.filter((c) => !c.occupied_by);
  const expectedCash = server ? Number(server.expected_cash_in_drawer) || 0 : 0;
  const serverDeskCash = server ? Number(server.cash_collected) || 0 : 0;
  const notOnShift = Math.max(0, expected.cash - serverDeskCash);
  const variance = counted === '' ? null : Number(counted) - expectedCash;
  const noteNeeded = variance !== null && closeNeedsNote(variance);
  const canSubmit = mode === 'open' ? !!counter && float !== '' : counted !== '' && (!noteNeeded || notes.trim().length >= MIN_NOTE);

  const submit = async () => {
    setBusy(true);
    setError('');
    try {
      onDone(mode === 'open' ? await openCounterShift(counter, float) : await closeCounterShift(counted, notes, handedTo));
    } catch (err) {
      setError(serverError(err, mode === 'open' ? 'Could not open the shift. Try again.' : 'Could not close the shift. Try again.'));
      setBusy(false);
    }
  };

  return (
    <HmsModal
      title={mode === 'open' ? 'Open the counter shift' : `Close ${s.counterNumber} · hand over`}
      description={mode === 'open' ? 'Choose your counter and count the opening cash float before taking any payment.' : 'Count the cash in the drawer. Billing signs off the closing; any difference is recorded with your note.'}
      onClose={onClose}
      width={620}
      footer={
        <>
          <HmsButton onClick={onClose}>Cancel</HmsButton>
          <HmsButton variant={mode === 'open' ? 'primary' : 'danger'} icon={mode === 'open' ? LockOpen : Lock} disabled={!canSubmit || busy} onClick={submit}>
            {busy ? (mode === 'open' ? 'Opening…' : 'Closing…') : mode === 'open' ? 'Open shift' : 'Close shift'}
          </HmsButton>
        </>
      }
    >
      {error && <div style={{ marginBottom: '16px' }}><HmsNotice tone="red">{error}</HmsNotice></div>}
      {mode === 'open' ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
          {data.counter.state !== 'ok' && !server && <HmsNotice tone="amber">Cannot reach the hospital server, so no counter can be opened right now.</HmsNotice>}
          {server && !free.length && <HmsNotice tone="amber">Every counter is in use. Ask Billing Admin to add a reception counter.</HmsNotice>}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: '16px' }}>
            <HmsField label="Counter" htmlFor="sh-counter" required hint="Counters are set up by Billing Admin">
              <select id="sh-counter" autoFocus style={INPUT} value={counter} onChange={(e) => setCounter(e.target.value)}>
                <option value="">Choose a counter</option>
                {data.counter.counters.map((c) => (
                  <option key={c.code} value={c.code} disabled={!!c.occupied_by}>
                    {c.name} · {c.location}{c.occupied_by ? ` (in use by ${c.occupied_by})` : ''}
                  </option>
                ))}
              </select>
            </HmsField>
            <HmsField label="Opening float" htmlFor="sh-float" required>
              <input id="sh-float" style={INPUT} inputMode="decimal" value={float} onChange={(e) => setFloat(e.target.value)} />
            </HmsField>
          </div>
        </div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
          <HmsSection title="Expected in the drawer">
            <HmsRow label="Opening float" value={format(s.openingFloat || 0)} />
            <HmsRow label="Cash taken on this shift" value={format(serverDeskCash)} />
            <HmsRow label={<strong>Cash expected</strong>} value={<strong>{format(expectedCash)}</strong>} />
            <HmsRow label="UPI / card (not in the drawer)" value={`${format(server ? Number(server.upi_collected) || 0 : 0)} · ${format(server ? Number(server.card_collected) || 0 : 0)}`} last />
          </HmsSection>
          {notOnShift >= 0.005 && (
            <HmsNotice tone="amber">
              {format(notOnShift)} of today's desk cash is not on this shift (taken before the shift opened, or still reaching the server). Count it separately or explain it in the note.
            </HmsNotice>
          )}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: '16px' }}>
            <HmsField label="Cash counted" htmlFor="sh-count" required hint={variance === null ? undefined : !closeNeedsNote(variance) ? 'Matches' : `${variance > 0 ? 'Excess' : 'Short'} ${format(Math.abs(variance))}`}>
              <input id="sh-count" autoFocus style={INPUT} inputMode="decimal" value={counted} onChange={(e) => setCounted(e.target.value)} />
            </HmsField>
            <HmsField label="Handed over to" htmlFor="sh-to" hint="Next shift or cashier (saved in the note)">
              <input id="sh-to" style={INPUT} value={handedTo} onChange={(e) => setHandedTo(e.target.value)} />
            </HmsField>
          </div>
          <HmsField label="Handover note" htmlFor="sh-note2" required={noteNeeded} hint={noteNeeded ? `Required: explain the difference (at least ${MIN_NOTE} characters)` : 'Pending issues for the next shift'}>
            <textarea id="sh-note2" style={TEXTAREA} value={notes} onChange={(e) => setNotes(e.target.value)} />
          </HmsField>
        </div>
      )}
    </HmsModal>
  );
};

/* ---------------- day-care beds ---------------- */

export const AllocateBedModal: React.FC<{ bed: FlatCampusBed; data: ReceptionData; onClose: () => void; onDone: (patient: string) => void }> = ({ bed, data, onClose, onDone }) => {
  const [uhid, setUhid] = useState(() => data.queue.find((t) => isWithDoctor(t))?.uhid || '');
  const [doctor, setDoctor] = useState('');
  const [nurse, setNurse] = useState('');
  const [reason, setReason] = useState('');
  const p = data.patients.find((x) => x.uhid === uhid);
  return (
    <HmsModal
      title={`Allocate ${bed.bed.bedNumber}`}
      description={`${bed.wardName} · ${bed.roomNumber}`}
      onClose={onClose}
      width={680}
      footer={
        <>
          <HmsButton onClick={onClose}>Cancel</HmsButton>
          <HmsButton
            variant="primary"
            icon={BedDouble}
            disabled={!p || !doctor || reason.trim().length < 3}
            onClick={() => {
              if (!p) return;
              const allocateLocal = () => patientJourneyService.allocateCampusBed(bed.buildingId, bed.floorId, bed.wardId, bed.bed.id, {
                patientName: patientName(p),
                uhid: p.uhid,
                ipdAdmissionNo: `DC-${Date.now().toString().slice(-6)}`,
                admissionDate: localStamp(),
                age: p.age || 0,
                gender: (String(p.gender).toUpperCase() as 'MALE' | 'FEMALE' | 'OTHER') || 'OTHER',
                diagnosis: reason.trim(),
                acuity: 'OBSERVATION',
                primaryDoctor: { id: data.doctors.find((d) => d.name === doctor)?.id || 'opd', name: doctor, specialty: data.doctors.find((d) => d.name === doctor)?.specialty || 'OPD' },
                consultingDoctors: [],
                primaryNurse: { id: 'opd-nurse', name: nurse.trim() || 'Duty nurse', shift: 'Morning' },
                cleanlinessStatus: 'SANITIZED',
              });
              const docRef = data.doctors.find((d) => d.name === doctor)?.id || doctor;
              void opdActions.allocateBed(bed, { uhid: p.uhid, doctor: docRef, doctorName: doctor, nurse: nurse.trim(), reason: reason.trim() }, allocateLocal).then((done) => done && onDone(patientName(p)));
            }}
          >
            Allocate bed
          </HmsButton>
        </>
      }
    >
      <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
        <HmsField label="Patient" htmlFor="ab-patient" required>
          <PatientPicker id="ab-patient" patients={data.patients} value={uhid} onChange={setUhid} />
        </HmsField>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: '16px' }}>
          <HmsField label="Ordering doctor" htmlFor="ab-doc" required>
            <select id="ab-doc" style={INPUT} value={doctor} onChange={(e) => setDoctor(e.target.value)}>
              <option value="" disabled>Choose a doctor…</option>
              {data.doctors.map((d) => (
                <option key={d.id}>{d.name}</option>
              ))}
            </select>
          </HmsField>
          <HmsField label="Nurse in charge" htmlFor="ab-nurse">
            <input id="ab-nurse" style={INPUT} value={nurse} onChange={(e) => setNurse(e.target.value)} />
          </HmsField>
          <div style={{ gridColumn: 'span 2' }}>
            <HmsField label="Reason / procedure" htmlFor="ab-reason" required hint="e.g. IV fluids, nebulisation, post-procedure observation">
              <input id="ab-reason" style={INPUT} value={reason} onChange={(e) => setReason(e.target.value)} />
            </HmsField>
          </div>
        </div>
        <span style={{ fontSize: '13px', color: HMS.label }}>Bed rate {bed.bed.dailyTariff ? `${bed.bed.dailyTariff} / day` : 'not set'} · charged by Billing from the ward tariff.</span>
      </div>
    </HmsModal>
  );
};

export const TransferBedModal: React.FC<{ bed: FlatCampusBed; data: ReceptionData; onClose: () => void; onDone: (to: string) => void }> = ({ bed, data, onClose, onDone }) => {
  const free = data.beds.filter((b) => b.bed.id !== bed.bed.id && b.bed.status === 'AVAILABLE' && b.bed.cleanlinessStatus !== 'NEEDS_CLEANING' && b.bed.cleanlinessStatus !== 'CLEANING_IN_PROGRESS');
  const [target, setTarget] = useState(free[0]?.bed.id || '');
  const t = free.find((b) => b.bed.id === target);
  return (
    <HmsModal
      title={`Move ${bed.bed.inpatientDetails?.patientName || 'patient'} to another bed`}
      description={`From ${bed.bed.bedNumber} · ${bed.wardName}`}
      onClose={onClose}
      footer={
        <>
          <HmsButton onClick={onClose}>Cancel</HmsButton>
          <HmsButton variant="primary" icon={ArrowRightLeft} disabled={!t} onClick={() => void opdActions.transferBed(bed, t).then((done) => done && onDone(t ? t.bed.bedNumber : ''))}>
            Move patient
          </HmsButton>
        </>
      }
    >
      {free.length ? (
        <HmsField label="Clean, vacant bed" htmlFor="tb-bed">
          <select id="tb-bed" autoFocus style={INPUT} value={target} onChange={(e) => setTarget(e.target.value)}>
            {free.map((b) => (
              <option key={b.bed.id} value={b.bed.id}>
                {b.bed.bedNumber} · {b.wardName} · {b.roomNumber}
              </option>
            ))}
          </select>
        </HmsField>
      ) : (
        <HmsNotice tone="amber">No clean vacant bed is available.</HmsNotice>
      )}
    </HmsModal>
  );
};

/* ---------------- reason prompt ---------------- */

export const ReasonModal: React.FC<{ title: string; description: string; label: string; confirm: string; danger?: boolean; onClose: () => void; onConfirm: (reason: string) => void; options?: string[] }> = ({ title, description, label, confirm, danger, onClose, onConfirm, options }) => {
  const [reason, setReason] = useState(options?.[0] || '');
  return (
    <HmsModal
      title={title}
      description={description}
      onClose={onClose}
      footer={
        <>
          <HmsButton onClick={onClose}>Back</HmsButton>
          <HmsButton variant={danger ? 'danger' : 'primary'} disabled={reason.trim().length < 3} onClick={() => onConfirm(reason.trim())}>
            {confirm}
          </HmsButton>
        </>
      }
    >
      <HmsField label={label} htmlFor="rs-reason" required>
        {options ? (
          <select id="rs-reason" autoFocus style={INPUT} value={reason} onChange={(e) => setReason(e.target.value)}>
            {options.map((o) => (
              <option key={o}>{o}</option>
            ))}
          </select>
        ) : (
          <input id="rs-reason" autoFocus style={INPUT} value={reason} onChange={(e) => setReason(e.target.value)} />
        )}
      </HmsField>
    </HmsModal>
  );
};
