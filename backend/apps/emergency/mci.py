"""Mass-casualty mode, ambulance divert and the shift-end co-sign lock (emergency plan phase 8).

- Mass-casualty incident: the in-charge starts one (one active at a time) and ends it. While it is active the desk
  registers casualties in bulk — each a temporary patient (rule E1) with a tag number MCI-YYYYMMDD-N-07 — and triage is
  one tap per casualty (the ordinary triage, vitals optional). The board and the Hospital Admin card show it.
- Ambulance divert: the in-charge asks ambulances to go elsewhere, with a reason, and lifts it. Information only: a
  walk-in or an ambulance that comes anyway is still registered (rule E1).
- Shift-end lock (rule E7): a doctor cannot sign off their ED shift while any verbal order they gave is not co-signed;
  the open patients they leave are listed for handover. Nothing clinical is blocked."""
from django.db import transaction
from django.utils import timezone

from apps.organization.numbering import next_doc
from apps.patients.models import Gender

from .models import AmbulanceDivert, ArrivalMode, EdOrder, EdVisit, MassCasualtyEvent, OPEN_STATES
from .services import EdError, _who, arrive

MAX_BATCH = 50


def _audit(action, by, **details):
    from apps.audit.models import AuditLog
    AuditLog.objects.create(action=action, entity_name='EmergencyDepartment', entity_id='ED', performed_by=by, details=details)


# ---------------------------------------------------------------- mass-casualty incident

def active_event():
    return MassCasualtyEvent.objects.filter(ended_at__isnull=True).first()


@transaction.atomic
def start(by, title, expected=None):
    title = (title or '').strip()[:160]
    if len(title) < 3:
        raise EdError('Name the incident (what and where).')
    if MassCasualtyEvent.objects.select_for_update().filter(ended_at__isnull=True).exists():
        raise EdError('A mass-casualty incident is already active: end it first.')
    try:
        expected = int(expected) if expected not in (None, '') else None
    except (TypeError, ValueError):
        raise EdError('Expected casualties must be a number.')
    e = MassCasualtyEvent.objects.create(
        code=next_doc(MassCasualtyEvent, 'code', f"MCI-{timezone.localtime():%Y%m%d}-", 1), title=title,
        expected=expected, started_by=by)
    _audit('ED_MCI_STARTED', by, event=e.code, title=title, expected=expected)
    return e


@transaction.atomic
def end(by):
    e = MassCasualtyEvent.objects.select_for_update().filter(ended_at__isnull=True).first()
    if not e:
        raise EdError('No mass-casualty incident is active.')
    e.ended_by, e.ended_at = by, timezone.now()
    e.save(update_fields=['ended_by', 'ended_at'])
    _audit('ED_MCI_ENDED', by, event=e.code, casualties=e.visits.count())
    return e


@transaction.atomic
def bulk_register(by, count, mode=ArrivalMode.AMBULANCE, genders=None):
    """`count` casualties in one call, each a temporary patient with the next tag number of the active incident."""
    e = MassCasualtyEvent.objects.select_for_update().filter(ended_at__isnull=True).first()
    if not e:
        raise EdError('Start the mass-casualty incident first.')
    try:
        count = int(count)
    except (TypeError, ValueError):
        raise EdError('Say how many casualties to register.')
    if not 1 <= count <= MAX_BATCH:
        raise EdError(f'Register between 1 and {MAX_BATCH} casualties at a time.')
    if mode not in (ArrivalMode.AMBULANCE, ArrivalMode.WALK_IN, ArrivalMode.POLICE):
        raise EdError('Casualties arrive by ambulance, on foot or with the police.')
    genders = list(genders or [])
    n = e.visits.count()
    out = []
    for i in range(count):
        n += 1
        tag = f'{e.code}-{n:02d}'
        g = genders[i] if i < len(genders) and genders[i] in Gender.values else Gender.OTHER
        v = arrive(by, mode=mode, label=f'Casualty {tag}', gender=g, chief_complaint=f'Mass casualty: {e.title}'[:255])
        v.mci_event, v.mci_tag = e, tag
        v.save(update_fields=['mci_event', 'mci_tag', 'updated_at'])
        out.append(v)
    _audit('ED_MCI_REGISTERED', by, event=e.code, count=count, first=out[0].mci_tag, last=out[-1].mci_tag)
    return out


def event_json(e):
    if not e:
        return None
    visits = list(e.visits.only('state', 'triage_category'))
    return {'id': str(e.id), 'code': e.code, 'title': e.title, 'expected': e.expected, 'startedAt': e.started_at,
            'startedBy': _who(e.started_by), 'endedAt': e.ended_at, 'registered': len(visits),
            'untriaged': sum(1 for v in visits if not v.triage_category and v.state in OPEN_STATES),
            'byTriage': {c: sum(1 for v in visits if v.triage_category == c) for c in {v.triage_category for v in visits} if c},
            'stillInEd': sum(1 for v in visits if v.state in OPEN_STATES)}


def casualties(e):
    """The incident's casualties, untriaged first, for the one-tap triage list."""
    from .services import visit_json
    qs = e.visits.select_related('patient', 'bed', 'attending_doctor').order_by('mci_tag')
    rows = [visit_json(v) for v in qs]
    return sorted(rows, key=lambda r: (r['triageCategory'] is not None, r['state'] == 'CLOSED'))


# ---------------------------------------------------------------- ambulance divert

def active_divert():
    return AmbulanceDivert.objects.filter(ended_at__isnull=True).select_related('started_by').first()


@transaction.atomic
def divert_on(by, reason):
    reason = (reason or '').strip()[:200]
    if len(reason) < 3:
        raise EdError('Give the reason for the divert.')
    if AmbulanceDivert.objects.select_for_update().filter(ended_at__isnull=True).exists():
        raise EdError('Ambulances are already diverted.')
    d = AmbulanceDivert.objects.create(reason=reason, started_by=by)
    _audit('ED_DIVERT_ON', by, reason=reason)
    return d


@transaction.atomic
def divert_off(by):
    d = AmbulanceDivert.objects.select_for_update().filter(ended_at__isnull=True).first()
    if not d:
        raise EdError('Ambulances are not diverted.')
    d.ended_by, d.ended_at = by, timezone.now()
    d.save(update_fields=['ended_by', 'ended_at'])
    _audit('ED_DIVERT_OFF', by, reason=d.reason, minutes=int((d.ended_at - d.started_at).total_seconds() // 60))
    return d


def divert_json(d):
    return {'reason': d.reason, 'since': d.started_at, 'by': _who(d.started_by)} if d else None


# ---------------------------------------------------------------- shift-end co-sign lock

def unsigned(doctor):
    return EdOrder.objects.filter(is_verbal=True, cosigned_at__isnull=True, ordered_by=doctor).exclude(status='CANCELLED')


def end_shift(doctor):
    """The doctor signs off their ED shift: refused while any of their verbal orders is not co-signed."""
    pending = unsigned(doctor).count()
    if pending:
        raise EdError(f'Co-sign your {pending} verbal order{"s" if pending > 1 else ""} before ending your shift.')
    handover = list(EdVisit.objects.filter(attending_doctor=doctor, state__in=OPEN_STATES).values_list('ed_number', flat=True))
    _audit('ED_SHIFT_END', doctor, handover=handover)
    return {'endedAt': timezone.now(), 'handover': handover}


def shift_status(doctor):
    return {'unsigned': unsigned(doctor).count(),
            'patients': list(EdVisit.objects.filter(attending_doctor=doctor, state__in=OPEN_STATES).values_list('ed_number', flat=True))}
