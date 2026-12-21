"""OT Phase 4 — in theatre (ot-plan.md Phase 4, R2 / R6; spec §2.1 RECEIVED_IN_OT -> IN_SURGERY -> IN_RECOVERY).

The case card is a list of IntraOpEntry rows: the WHO Sign-In / Time-Out / Sign-Out, one-tap time stamps, the swab /
needle / instrument count, the anaesthesia drug and vitals log, consumables and implants. Entries are never edited;
a wrong one is voided with a reason. Hard gates (never waived, not even in an emergency — ot-plan §3):
- start of surgery needs the Sign-In; the incision needs the Time-Out;
- the Sign-Out needs the closure time and a closing count that matches (or a clear X-ray read by the surgeon, OT-WF-4);
- recovery needs the Sign-Out.
Charging the consumables and implants, and the Inventory / Pharmacy / Accounts links, are Phase 7. Recovery, the
notes and the hand-off (Phase 5) are in apps/ot/recovery.py and share this card."""
from datetime import timedelta

from django.db import transaction
from django.utils import timezone
from django.utils.dateparse import parse_datetime

from apps.accounts.models import RoleType
from apps.audit.models import AuditLog

from .models import IntraOpEntry, IntraOpKind, SurgeryStatus
from . import charges, recovery
from .permissions import is_ot_member, ot_role
from .services import OtDenied, OtError, _event, _get, _name, _reason, _sync_admission

K = IntraOpKind
S = SurgeryStatus
IN_OT = (S.RECEIVED_IN_OT, S.IN_SURGERY)
LOGGING = (S.RECEIVED_IN_OT, S.IN_SURGERY, S.IN_RECOVERY)

RECORDERS = {
    K.SIGN_IN: {RoleType.NURSE, RoleType.ANESTHETIST},
    K.TIME_OUT: {RoleType.NURSE, RoleType.SURGEON},
    K.SIGN_OUT: {RoleType.NURSE},
    K.TIME: {RoleType.NURSE, RoleType.ANESTHETIST, RoleType.SURGEON},
    K.COUNT: {RoleType.NURSE},
    K.XRAY: {RoleType.SURGEON},
    K.DRUG: {RoleType.ANESTHETIST},
    K.VITALS: {RoleType.ANESTHETIST, RoleType.NURSE},          # the nurse takes them in recovery
    K.CONSUMABLE: {RoleType.NURSE},
    K.IMPLANT: {RoleType.NURSE},
    **recovery.RECORDERS,
}
WHO_STEPS = (K.SIGN_IN, K.TIME_OUT, K.SIGN_OUT)

# The WHO Surgical Safety Checklist. `confirm`: ticks that must be true. `answers`: questions with the allowed answers;
# `follow`: (question, answer) -> the tick or text that answer then needs.
WHO = {
    K.SIGN_IN: {
        'confirm': {'identityConfirmed': 'Patient identity confirmed', 'siteConfirmed': 'Site confirmed',
                    'procedureConfirmed': 'Procedure confirmed', 'consentConfirmed': 'Consent confirmed',
                    'siteMarked': 'Site marked (or not applicable)', 'machineChecked': 'Anaesthesia machine and medication check complete',
                    'oximeterOn': 'Pulse oximeter on and working'},
        'answers': {'allergy': ('YES', 'NO'), 'difficultAirway': ('YES', 'NO'), 'bloodLoss500': ('YES', 'NO')},
        'follow': {('allergy', 'YES'): ('allergyDetails', 'text'), ('difficultAirway', 'YES'): ('airwayEquipmentReady', 'tick'),
                   ('bloodLoss500', 'YES'): ('ivAccessReady', 'tick')},
    },
    K.TIME_OUT: {
        'confirm': {'teamIntroduced': 'Team introduced by name and role',
                    'patientSiteProcedureConfirmed': 'Surgeon, anaesthetist and nurse confirm patient, site and procedure',
                    'criticalEventsReviewed': 'Anticipated critical events reviewed'},
        'answers': {'antibiotic': ('YES', 'NOT_APPLICABLE'), 'imaging': ('YES', 'NOT_APPLICABLE')},
        'follow': {},
    },
    K.SIGN_OUT: {
        'confirm': {'procedureRecorded': 'Name of the procedure recorded', 'equipmentChecked': 'Equipment problems addressed'},
        'answers': {'specimen': ('YES', 'NOT_APPLICABLE')},
        'follow': {('specimen', 'YES'): ('specimenLabel', 'text')},
    },
}
MARKS = ('WHEELS_IN', 'ANAESTHESIA_START', 'INCISION', 'CLOSURE', 'ANAESTHESIA_END', 'WHEELS_OUT')
AFTER = {'INCISION': 'WHEELS_IN', 'CLOSURE': 'INCISION', 'ANAESTHESIA_END': 'ANAESTHESIA_START', 'WHEELS_OUT': 'WHEELS_IN'}
COUNTED = ('swabs', 'needles', 'instruments')
ROUTES = ('IV', 'IM', 'SC', 'INHALED', 'SPINAL', 'EPIDURAL', 'LOCAL', 'ORAL', 'OTHER')
VITAL_RANGES = {'hr': (20, 250), 'sbp': (30, 280), 'dbp': (10, 180), 'spo2': (40, 100), 'etco2': (5, 100), 'temp': (30, 43)}
BACK_TIME_LIMIT = timedelta(hours=2)    # a forgotten tap may be entered up to 2 h late, with a reason
BACK_TIME_FREE = timedelta(minutes=5)


# ---------------------------------------------------------------- reading the card

def _live(s):
    return [e for e in s.intraop.select_related('by', 'voided_by').order_by('at', 'created_at')]


def entry_dict(e):
    return {'id': str(e.id), 'kind': e.kind, 'value': e.value, 'at': e.at.isoformat(), 'by': _name(e.by),
            'voided': e.voided_at is not None, 'voidedBy': _name(e.voided_by), 'voidReason': e.void_reason}


def _active(entries, kind):
    return [e for e in entries if e.kind == kind and not e.voided_at]


def _times(entries):
    return {e.value['mark']: e for e in _active(entries, K.TIME)}


def count_state(entries):
    counts = _active(entries, K.COUNT)
    initial = next((e for e in reversed(counts) if e.value['stage'] == 'INITIAL'), None)
    closing = next((e for e in reversed(counts) if e.value['stage'] == 'CLOSING'), None)
    added = {k: sum(int(e.value.get(k) or 0) for e in counts if e.value['stage'] == 'ADDED') for k in COUNTED}
    expected = {k: int(initial.value[k]) + added[k] for k in COUNTED} if initial else None
    mismatch = [k for k in COUNTED if closing and expected and int(closing.value[k]) != expected[k]]
    xray = next((e for e in reversed(_active(entries, K.XRAY)) if closing and e.created_at > closing.created_at), None)
    ok = bool(closing and expected and (not mismatch or (xray and xray.value.get('clear'))))
    return {'initial': initial.value if initial else None, 'added': added, 'expected': expected,
            'closing': closing.value if closing else None, 'mismatch': mismatch,
            'xray': entry_dict(xray) if xray else None, 'ok': ok}


def blockers(s, entries=None):
    """What stops the next move: to surgery (from RECEIVED_IN_OT) or to recovery (from IN_SURGERY)."""
    entries = _live(s) if entries is None else entries
    if s.status == S.RECEIVED_IN_OT:
        return [] if _active(entries, K.SIGN_IN) else ['WHO Sign-In']
    if s.status == S.IN_SURGERY:
        return [] if _active(entries, K.SIGN_OUT) else ['WHO Sign-Out']
    return []


def _signout_blockers(entries):
    out, times = [], _times(entries)
    if not _active(entries, K.TIME_OUT):
        out.append('WHO Time-Out')
    if 'CLOSURE' not in times:
        out.append('the closure time')
    c = count_state(entries)
    if not c['closing']:
        out.append('the closing count')
    elif not c['ok']:
        out.append(f"the count matching ({', '.join(c['mismatch'])} differ; recount, or the surgeon records a clear X-ray)")
    return out


def card(s):
    entries = _live(s)
    times = _times(entries)
    who = {k: (entry_dict(_active(entries, k)[0]) if _active(entries, k) else None) for k in WHO_STEPS}
    by_kind = lambda k: [entry_dict(e) for e in entries if e.kind == k]
    return {
        'surgeryId': str(s.id), 'status': s.status, 'urgency': s.urgency, 'anaesthesiaType': s.anaesthesia_type,
        'who': who, 'whoQuestions': {k: {'confirm': v['confirm'], 'answers': v['answers'],
                                         'follow': [{'question': q, 'answer': a, 'needs': n, 'type': t} for (q, a), (n, t) in v['follow'].items()]}
                                     for k, v in WHO.items()},
        'times': {m: ({'at': times[m].at.isoformat(), 'by': _name(times[m].by), 'id': str(times[m].id), **(
            {'backTimed': times[m].value['reason']} if times[m].value.get('reason') else {})} if m in times else None) for m in MARKS},
        'count': count_state(entries), 'counts': by_kind(K.COUNT),
        'drugs': by_kind(K.DRUG), 'vitals': by_kind(K.VITALS), 'consumables': by_kind(K.CONSUMABLE), 'implants': by_kind(K.IMPLANT),
        'blockers': blockers(s, entries), 'signOutBlockers': _signout_blockers(entries) if s.status == S.IN_SURGERY else [],
        'recordedBy': {k: sorted(v) for k, v in RECORDERS.items()}, 'routes': ROUTES,
        'recovery': recovery.state(s, entries),
    }


# ---------------------------------------------------------------- recording

def _int(d, key, lo, hi, what, required=True):
    v = d.get(key)
    if v in (None, ''):
        if required:
            raise OtError(f'Give {what}.')
        return None
    try:
        n = float(v) if key == 'temp' else int(v)
    except (TypeError, ValueError):
        raise OtError(f'{what[0].upper() + what[1:]} must be a number.')
    if not lo <= n <= hi:
        raise OtError(f'{what[0].upper() + what[1:]} must be between {lo} and {hi}.')
    return n


def _text(d, key, what, n=2, required=True):
    v = str(d.get(key) or '').strip()
    if required and len(v) < n:
        raise OtError(f'Give {what}.')
    return v[:300]


def _who(kind, d, entries):
    spec = WHO[kind]
    unticked = [label for k, label in spec['confirm'].items() if d.get(k) is not True]
    if unticked:
        raise OtError(f"{IntraOpKind(kind).label}: confirm {'; '.join(unticked).lower()}.")
    value = {k: True for k in spec['confirm']}
    for q, allowed in spec['answers'].items():
        a = str(d.get(q) or '').upper()
        if a not in allowed:
            raise OtError(f"{IntraOpKind(kind).label}: answer '{q}' ({' / '.join(allowed).lower()}).")
        value[q] = a
    for (q, a), (need, typ) in spec['follow'].items():
        if value[q] == a:
            if typ == 'tick':
                if d.get(need) is not True:
                    raise OtError(f"{IntraOpKind(kind).label}: '{q}' is yes, so confirm {need}.")
                value[need] = True
            else:
                value[need] = _text(d, need, need)
    if kind == K.SIGN_OUT:
        value['count'] = count_state(entries)['closing']
    for k in ('notes', 'equipmentProblems', 'recoveryConcerns'):
        if str(d.get(k) or '').strip():
            value[k] = _text(d, k, k, required=False)
    return value


def _when_at(s, d, entries):
    now = timezone.now()
    if not d.get('at'):
        return now, ''
    at = parse_datetime(str(d['at']))
    if not at:
        raise OtError('Give the time as a date and time.')
    at = timezone.make_aware(at) if timezone.is_naive(at) else at
    if at > now + timedelta(minutes=1):
        raise OtError('A time stamp cannot be in the future.')
    if now - at > BACK_TIME_LIMIT:
        raise OtError('A time stamp can be entered at most 2 hours late; record it in the notes instead.')
    received = next((e.at for e in s.events.all() if e.to_status == S.RECEIVED_IN_OT), None)
    if received and at < received - timedelta(minutes=1):
        raise OtError('That time is before the patient was received in OT.')
    reason = ''
    if now - at > BACK_TIME_FREE:
        reason = _reason(d)                        # a late entry says why
    return at, reason


def _time(s, d, entries):
    mark = str(d.get('mark') or '').upper()
    if mark not in MARKS:
        raise OtError(f"Choose the time stamp: {', '.join(m.lower().replace('_', ' ') for m in MARKS)}.")
    times = _times(entries)
    if mark in times:
        raise OtError(f"{mark.lower().replace('_', ' ').capitalize()} is already stamped; void it first to correct it.")
    if mark == 'WHEELS_OUT':
        raise OtError('Wheels out is stamped when the patient moves to recovery.')
    if mark != 'WHEELS_IN' and s.status != S.IN_SURGERY:
        raise OtError('Start the surgery first.')
    if mark == 'INCISION' and not _active(entries, K.TIME_OUT):
        raise OtError('The WHO Time-Out comes before the incision.')
    if mark == 'CLOSURE' and 'INCISION' not in times:
        raise OtError('Stamp the incision before the closure.')
    if mark == 'ANAESTHESIA_END' and 'ANAESTHESIA_START' not in times:
        raise OtError('Stamp the anaesthesia start first.')
    at, reason = _when_at(s, d, entries)
    before = times.get(AFTER.get(mark))
    if before and at < before.at:
        raise OtError(f"{mark.lower().replace('_', ' ').capitalize()} cannot be before {before.value['mark'].lower().replace('_', ' ')}.")
    value = {'mark': mark}
    if reason:
        value['reason'] = reason
    return value, at


def _count(s, d, entries):
    stage = str(d.get('stage') or '').upper()
    if stage not in ('INITIAL', 'ADDED', 'CLOSING'):
        raise OtError('Choose the count: initial, added or closing.')
    have_initial = any(e.value['stage'] == 'INITIAL' for e in _active(entries, K.COUNT))
    if stage != 'INITIAL' and not have_initial:
        raise OtError('Record the initial count first.')
    if stage == 'CLOSING' and s.status != S.IN_SURGERY:
        raise OtError('The closing count is taken during surgery, before the Sign-Out.')
    if stage == 'ADDED':
        value = {k: _int(d, k, 0, 500, f'the {k} added', required=False) or 0 for k in COUNTED}
        if not any(value.values()):
            raise OtError('Give what was added to the field.')
    else:
        value = {k: _int(d, k, 0, 500, f'the {k} count') for k in COUNTED}
    return {'stage': stage, **value}


def _xray(s, d, entries):
    c = count_state(entries)
    if not c['closing'] or not c['mismatch']:
        raise OtError('An X-ray is recorded only when the closing count does not match.')
    if not isinstance(d.get('clear'), bool):
        raise OtError('Say whether the X-ray is clear of retained items.')
    return {'clear': d['clear'], 'note': _text(d, 'note', 'the X-ray finding', 3), 'mismatch': c['mismatch']}


def _drug(d):
    route = str(d.get('route') or '').upper()
    if route not in ROUTES:
        raise OtError('Choose the route.')
    dose = d.get('dose')
    try:
        dose = float(dose)
    except (TypeError, ValueError):
        raise OtError('Give the dose as a number.')
    if dose <= 0:
        raise OtError('The dose must be more than zero.')
    return {'drug': _text(d, 'drug', 'the drug'), 'dose': dose, 'unit': _text(d, 'unit', 'the unit', 1), 'route': route}


def _vitals(d):
    v = {k: _int(d, k, lo, hi, k.upper() if k != 'temp' else 'the temperature', required=False) for k, (lo, hi) in VITAL_RANGES.items()}
    v = {k: x for k, x in v.items() if x is not None}
    if not v:
        raise OtError('Give at least one reading.')
    if ('sbp' in v) != ('dbp' in v):
        raise OtError('Give both the systolic and diastolic pressure.')
    return v


def _consumable(d):
    return {'item': _text(d, 'item', 'the item'), 'qty': _int(d, 'qty', 1, 1000, 'the quantity'), 'unit': _text(d, 'unit', 'the unit', 1, required=False) or 'nos'}


def _implant(d):
    return {'item': _text(d, 'item', 'the implant'), 'serial': _text(d, 'serial', 'the serial number'),
            'batch': _text(d, 'batch', 'the batch / lot number'), 'vendor': _text(d, 'vendor', 'vendor', required=False),
            'size': _text(d, 'size', 'size', required=False)}


def _allowed(actor, kind):
    if not is_ot_member(actor) or ot_role(actor) not in RECORDERS[kind]:
        who = ', '.join(r.replace('_', ' ').lower() for r in sorted(RECORDERS[kind]))
        raise OtDenied(f'{IntraOpKind(kind).label} is recorded by the OT {who}.')


@transaction.atomic
def record(actor, sid, kind, d):
    kind = str(kind or '').upper()
    if kind not in IntraOpKind.values:
        raise OtError('Unknown case card entry.')
    if kind == K.HANDOVER:
        raise OtError('The handover is given with the move to the ward.')
    if kind in recovery.KINDS:
        s = _get(sid)
        return recovery.record(actor, s, kind, d, _live(s))
    _allowed(actor, kind)
    s = _get(sid)
    if s.status not in LOGGING:
        raise OtError('The case card is open from receiving in OT until the patient leaves recovery.')
    entries = _live(s)
    at = timezone.now()
    if kind in WHO_STEPS:
        if _active(entries, kind):
            raise OtError(f'{IntraOpKind(kind).label} is already done.')
        if kind == K.SIGN_IN and s.status != S.RECEIVED_IN_OT:
            raise OtError('The Sign-In is done before induction, while the patient is received in OT.')
        if kind == K.TIME_OUT and (s.status != S.IN_SURGERY or not _active(entries, K.SIGN_IN)):
            raise OtError('The Time-Out is done in surgery, after the Sign-In and before the incision.')
        if kind == K.SIGN_OUT:
            if s.status != S.IN_SURGERY:
                raise OtError('The Sign-Out is done before the patient leaves theatre.')
            gone = _signout_blockers(entries)
            if gone:
                raise OtError(f"Sign-Out blocked: {'; '.join(gone)}.")
        value = _who(kind, d, entries)
    elif kind == K.TIME:
        value, at = _time(s, d, entries)
    else:
        if kind in (K.COUNT, K.XRAY) and (s.status == S.IN_RECOVERY or _active(entries, K.SIGN_OUT)):
            raise OtError('The count is closed: the Sign-Out is done.')
        value = {K.COUNT: lambda: _count(s, d, entries), K.XRAY: lambda: _xray(s, d, entries), K.DRUG: lambda: _drug(d),
                 K.VITALS: lambda: _vitals(d), K.CONSUMABLE: lambda: _consumable(d), K.IMPLANT: lambda: _implant(d)}[kind]()
        if str(d.get('notes') or '').strip():
            value['notes'] = _text(d, 'notes', 'notes', required=False)
        if kind in (K.CONSUMABLE, K.IMPLANT):     # Phase 7: from the item list -> out of the OT store; else a typed price
            value = charges.take_from_store(actor, s, d, value)
            if value['stock'] == 'NOT_TRACKED' and charges.price_of(d) is not None:
                value['unitPrice'] = charges.price_of(d)
    e = IntraOpEntry.objects.create(surgery=s, kind=kind, value=value, at=at, by=actor)
    if kind == K.IMPLANT:
        charges.register_implant(actor, s, e)      # the Accounts implant register (vendor-bill matching)
    AuditLog.objects.create(action='OT_INTRAOP_RECORDED', entity_name='SurgeryBooking', entity_id=str(s.id), performed_by=actor,
                            details={'kind': kind, 'value': value, 'entry': str(e.id)})
    return e


@transaction.atomic
def void(actor, entry_id, d):
    e = IntraOpEntry.objects.select_for_update().filter(id=entry_id).first()
    if not e or e.voided_at:
        raise OtError('No entry with that id to void.')
    if e.kind in WHO_STEPS or e.kind in (K.XRAY, K.FIT_FOR_WARD, K.HANDOVER, K.OP_NOTE, K.ANAES_NOTE):
        raise OtError('A WHO step, X-ray finding, fit for ward, handover or signed note is not voided; a note is amended instead.')
    _allowed(actor, e.kind)
    s = _get(e.surgery_id)
    if s.status not in LOGGING:
        raise OtError('The case card is closed.')
    if e.kind in (K.TIME, K.COUNT) and _active(_live(s), K.SIGN_OUT):
        raise OtError('Times and counts are closed by the Sign-Out.')
    if s.charges_posted_at:
        raise OtError('The charges are posted; Billing corrects the bill.')
    reason = _reason(d)
    if e.kind in (K.CONSUMABLE, K.IMPLANT):        # Phase 7: back to the OT store, out of the implant register
        if e.kind == K.IMPLANT:
            charges.unregister_implant(e)
        charges.put_back(actor, e)
    e.voided_at, e.voided_by, e.void_reason = timezone.now(), actor, reason
    e.save(update_fields=['voided_at', 'voided_by', 'void_reason'])
    AuditLog.objects.create(action='OT_INTRAOP_VOIDED', entity_name='IntraOpEntry', entity_id=str(e.id), performed_by=actor,
                            details={'surgery': str(s.id), 'kind': e.kind, 'reason': e.void_reason})
    return s


# ---------------------------------------------------------------- the two moves

def _stamp(s, actor, mark):
    if not IntraOpEntry.objects.filter(surgery=s, kind=K.TIME, value__mark=mark, voided_at__isnull=True).exists():
        IntraOpEntry.objects.create(surgery=s, kind=K.TIME, value={'mark': mark, 'auto': True}, at=timezone.now(), by=actor)


@transaction.atomic
def start_surgery(actor, sid, d):
    """RECEIVED_IN_OT -> IN_SURGERY by the anaesthetist or surgeon, after the WHO Sign-In (spec §2.1). Wheels-in is
    stamped now if nobody tapped it."""
    if not is_ot_member(actor) or ot_role(actor) not in {RoleType.ANESTHETIST, RoleType.SURGEON}:
        raise OtDenied('The anaesthetist or surgeon starts the surgery.')
    s = _get(sid)
    if s.status != S.RECEIVED_IN_OT:
        raise OtError('Only a patient received in OT can go into surgery.')
    if blockers(s):
        raise OtError('The WHO Sign-In is done before the surgery starts.')
    _stamp(s, actor, 'WHEELS_IN')
    old, s.status = s.status, S.IN_SURGERY
    s.save(update_fields=['status', 'updated_at'])
    _event(s, actor, old)
    _sync_admission(s, actor)
    return s


@transaction.atomic
def to_recovery(actor, sid, d):
    """IN_SURGERY -> IN_RECOVERY by the anaesthetist, after the WHO Sign-Out (which needs the closure time and the
    count). Wheels-out is stamped now; the theatre is free from this moment."""
    if not is_ot_member(actor) or actor.role != RoleType.ANESTHETIST:
        raise OtDenied('The anaesthetist hands the patient over to recovery.')
    s = _get(sid)
    if s.status != S.IN_SURGERY:
        raise OtError('Only a patient in surgery moves to recovery.')
    if blockers(s):
        raise OtError('The WHO Sign-Out is done before the patient leaves theatre.')
    _stamp(s, actor, 'WHEELS_OUT')
    old, s.status = s.status, S.IN_RECOVERY
    s.save(update_fields=['status', 'updated_at'])
    times = _times(_live(s))
    minutes = int((times['CLOSURE'].at - times['INCISION'].at).total_seconds() // 60)
    _event(s, actor, old, operationMinutes=minutes)
    _sync_admission(s, actor)
    return s
