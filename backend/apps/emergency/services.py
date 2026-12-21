"""ED visit rules (emergency plan §3, phase 2): arrival → triage → bed → doctor, Code Blue, identification, and the live
board with its timers. Every step is one call; views only check who may call it."""
from datetime import timedelta

from django.db import IntegrityError, transaction
from django.utils import timezone

from apps.audit.models import AuditLog
from apps.opd.models import OpdEmergencyAlert, TriageCategory
from apps.organization.numbering import next_doc
from apps.patients.merge import create_temporary_patient, merge_patient
from apps.patients.models import Gender, Patient

from apps.accounts.models import RoleType

from .models import (
    OPEN_STATES, ArrivalMode, BayType, BedStatus, EdBed, EdNote, EdOrder, EdTriage, EdVisit, EdVitals, NoteKind,
    OrderKind, OrderStatus, VisitState,
)
from . import links
from .permissions import IN_CHARGE, is_ed_member


class EdError(ValueError):
    """An ED step was refused (the view answers 400 with the message)."""


# door-to-doctor targets in minutes, by triage category (5-level scale)
DOCTOR_TARGET = {
    TriageCategory.IMMEDIATE: 0, TriageCategory.VERY_URGENT: 10, TriageCategory.URGENT: 60,
    TriageCategory.STANDARD: 120, TriageCategory.NON_URGENT: 240,
}
TRIAGE_TARGET = 15  # minutes from arrival to triage
# preferred bays per category, best first
BAY_PREFERENCE = {
    TriageCategory.IMMEDIATE: [BayType.RESUS, BayType.MAJORS],
    TriageCategory.VERY_URGENT: [BayType.MAJORS, BayType.RESUS],
    TriageCategory.URGENT: [BayType.MAJORS, BayType.MINORS],
    TriageCategory.STANDARD: [BayType.MINORS, BayType.MAJORS],
    TriageCategory.NON_URGENT: [BayType.MINORS],
}
VITAL_FIELDS = ('pulse', 'bp_systolic', 'bp_diastolic', 'resp_rate', 'spo2', 'gcs', 'pain_score', 'blood_sugar')


def _audit(action, visit, by, **details):
    AuditLog.objects.create(action=action, entity_name='EdVisit', entity_id=str(visit.id), performed_by=by,
                            details={'ed_number': visit.ed_number, **details})


def _open(visit):
    if visit.state not in OPEN_STATES or visit.state == VisitState.BROUGHT_DEAD:
        raise EdError(f'{visit.ed_number} is not an active ED visit.')


@transaction.atomic
def arrive(by, mode=ArrivalMode.WALK_IN, uhid=None, label='', gender=Gender.OTHER, approx_age=None, **details):
    """A new ED visit in one call. No uhid → a temporary patient (rule E1). Brought dead → MLC, no bed."""
    if mode not in ArrivalMode.values:
        raise EdError('Unknown arrival mode.')
    if uhid:
        patient = Patient.objects.filter(uhid=uhid, is_deleted=False).first()
        if not patient:
            raise EdError(f'No active patient record {uhid}.')
        if EdVisit.objects.filter(patient=patient, state__in=OPEN_STATES).exists():
            raise EdError(f'{uhid} already has an open ED visit.')
    else:
        if not label:
            label = f'Unknown {Gender(gender).label}' + (f' ~{approx_age}' if approx_age else '')
        patient = create_temporary_patient(by, label=label, gender=gender, approx_age=approx_age)
    dead = mode == ArrivalMode.BROUGHT_DEAD
    visit = EdVisit.objects.create(
        ed_number=next_doc(EdVisit, 'ed_number', f"ED-{timezone.localtime().strftime('%Y%m%d')}-", 3),
        patient=patient, arrival_mode=mode, registered_by=by,
        state=VisitState.BROUGHT_DEAD if dead else VisitState.ARRIVED,
        is_mlc=dead or mode == ArrivalMode.POLICE or bool(details.get('is_mlc')),
        **{k: (details.get(k) or '').strip() for k in (
            'chief_complaint', 'ambulance_provider', 'ambulance_vehicle', 'handover_note', 'referred_from',
            'attendant_name', 'attendant_phone')})
    _audit('ED_ARRIVAL', visit, by, mode=mode, uhid=patient.uhid, mlc=visit.is_mlc)
    if visit.is_mlc:
        from .legal import open_record
        open_record(visit, by)
    return visit


def suggest_bed(category):
    for bay in BAY_PREFERENCE.get(category, [BayType.MAJORS]):
        bed = EdBed.objects.filter(is_active=True, status=BedStatus.AVAILABLE, bay_type=bay).order_by('sort_order', 'code').first()
        if bed:
            return bed
    return None


@transaction.atomic
def assign_bed(visit, bed, by):
    visit = EdVisit.objects.select_for_update().get(pk=visit.pk)
    _open(visit)
    bed = EdBed.objects.select_for_update().get(pk=bed.pk)
    if bed.pk == visit.bed_id:
        return visit
    if not bed.is_active or bed.status != BedStatus.AVAILABLE:
        raise EdError(f'Bed {bed.code} is not available.')
    old = visit.bed
    if old:
        old.status = BedStatus.CLEANING  # a vacated bay is cleaned before the next patient
        old.save(update_fields=['status', 'updated_at'])
    bed.status = BedStatus.OCCUPIED
    bed.save(update_fields=['status', 'updated_at'])
    visit.bed = bed
    try:
        visit.save(update_fields=['bed', 'updated_at'])
    except IntegrityError:
        raise EdError(f'Bed {bed.code} is already taken.')
    _audit('ED_BED', visit, by, bed=bed.code, previous=old.code if old else None)
    return visit


def _vitals(data):
    """The vital signs in `data`, as numbers (blank ones left out)."""
    vitals = {}
    for f in VITAL_FIELDS:
        v = data.get(f)
        if v not in (None, ''):
            try:
                vitals[f] = int(v)
            except (TypeError, ValueError):
                raise EdError(f'{f.replace("_", " ").capitalize()} must be a number.')
    temp = data.get('temperature')
    try:
        vitals['temperature'] = round(float(temp), 1) if temp not in (None, '') else None
    except (TypeError, ValueError):
        raise EdError('Temperature must be a number.')
    return vitals


@transaction.atomic
def triage(visit, by, category, auto_bed=True, **data):
    """Record a triage (first or repeat). The first triage of a patient without a bed takes the best free bay."""
    visit = EdVisit.objects.select_for_update().get(pk=visit.pk)
    _open(visit)
    if category not in TriageCategory.values:
        raise EdError('Choose a triage category.')
    EdTriage.objects.create(visit=visit, category=category, triaged_by=by,
                            note=(data.get('note') or '').strip()[:255], **_vitals(data))
    first = not visit.triaged_at
    visit.triage_category = category
    if first:
        visit.triaged_at = timezone.now()
    if visit.state == VisitState.ARRIVED:
        visit.state = VisitState.TRIAGED
    if data.get('chief_complaint'):
        visit.chief_complaint = data['chief_complaint'].strip()[:255]
    visit.save()
    _audit('ED_TRIAGE', visit, by, category=category, repeat=not first)
    from .bill import raise_facility_charge
    raise_facility_charge(visit, by)
    if auto_bed and not visit.bed_id:
        bed = suggest_bed(category)
        if bed:
            visit = assign_bed(visit, bed, by)
    return visit


@transaction.atomic
def take_patient(visit, doctor):
    """The doctor takes the patient: door-to-doctor stops, treatment starts."""
    visit = EdVisit.objects.select_for_update().get(pk=visit.pk)
    _open(visit)
    if visit.attending_doctor_id and visit.attending_doctor_id != doctor.pk:
        previous = visit.attending_doctor
        _audit('ED_HANDOVER', visit, doctor, previous=previous.get_full_name() or previous.email)
    visit.attending_doctor = doctor
    if not visit.seen_at:
        visit.seen_at = timezone.now()
    if visit.state in (VisitState.ARRIVED, VisitState.TRIAGED):
        visit.state = VisitState.UNDER_TREATMENT
    visit.save()
    _audit('ED_SEEN', visit, doctor)
    return visit


def code_blue(visit, by, condition=''):
    _open(visit)
    p = visit.patient
    alert = OpdEmergencyAlert.objects.create(
        kind='CODE_BLUE', location=f"Emergency {visit.bed.code if visit.bed_id else 'arrival area'}", patient=p,
        patient_name=f'{p.first_name} {p.last_name}'.strip(), gender=p.gender,
        condition=condition.strip() or 'Code Blue', raised_by=by)
    _audit('ED_CODE_BLUE', visit, by, alert=str(alert.id))
    return alert


def attend_code_blue(alert, doctor, outcome=''):
    if alert.status != 'ACTIVE':
        raise EdError('This Code Blue is already attended.')
    alert.status, alert.attended_by, alert.attended_at, alert.outcome = 'ATTENDED', doctor, timezone.now(), outcome.strip()
    alert.save(update_fields=['status', 'attended_by', 'attended_at', 'outcome'])
    return alert


@transaction.atomic
def identify(visit, by, reason, uhid=None, details=None):
    """Put the identified patient on the visit: merge the temporary record into an existing one (uhid), or register the
    real details as a new record and merge into that. Everything already done on the visit moves with it."""
    visit = EdVisit.objects.select_for_update().select_related('patient').get(pk=visit.pk)
    temp = visit.patient
    if not temp.is_temporary:
        raise EdError(f'{visit.ed_number} is already on an identified patient record.')
    if uhid:
        target = Patient.objects.filter(uhid=uhid, is_deleted=False).first()
        if not target:
            raise EdError(f'No active patient record {uhid}.')
        if target.is_temporary:
            raise EdError('Merge into an identified patient record, not another temporary one.')
    else:
        d = details or {}
        missing = [k for k in ('first_name', 'last_name', 'date_of_birth', 'phone_number') if not (d.get(k) or '').strip()]
        if missing:
            raise EdError('Name, date of birth and phone are needed to register the patient.')
        target = Patient.objects.create(
            uhid=Patient.generate_uhid(), gender=d.get('gender') or temp.gender,
            **{k: d[k].strip() for k in ('first_name', 'last_name', 'date_of_birth', 'phone_number')})
    merge_patient(temp, target, by, reason)
    visit.refresh_from_db()
    _audit('ED_IDENTIFIED', visit, by, temp=temp.uhid, uhid=target.uhid)
    return visit


# ---------------------------------------------------------------- phase 3: orders, verbal orders, notes, vitals

COSIGN_HOURS = 12  # a verbal order is co-signed within one shift (plan §9.2); after that it is overdue to the in-charge


def _prescriber(by, verbal_from):
    """Who is responsible for an order: the ordering doctor, or, for a verbal order, the doctor who gave it."""
    if verbal_from is None:
        if by.role != RoleType.DOCTOR:
            raise EdError('Only a doctor orders directly. Record it as a verbal order from the doctor who gave it.')
        return by
    if by.role == RoleType.DOCTOR:
        raise EdError('A doctor orders directly, not as a verbal order.')
    if verbal_from.role != RoleType.DOCTOR or not verbal_from.is_active or not is_ed_member(verbal_from):
        raise EdError('A verbal order must come from an active Emergency doctor.')
    return verbal_from


def _new_order(visit, by, doctor, kind, name, instructions='', order_set=None):
    verbal = doctor.pk != by.pk
    return EdOrder.objects.create(
        visit=visit, kind=kind, name=name, instructions=instructions, order_set=order_set, ordered_by=doctor,
        is_verbal=verbal, received_by=by if verbal else None,
        cosign_due_at=timezone.now() + timedelta(hours=COSIGN_HOURS) if verbal else None)


@transaction.atomic
def place_order(visit, by, kind, name, instructions='', verbal_from=None):
    """One order, recorded now: by a doctor, or by a nurse as a verbal order to be co-signed later (rule E7)."""
    _open(visit)
    doctor = _prescriber(by, verbal_from)
    name = (name or '').strip()[:120]
    if kind not in OrderKind.values or not name:
        raise EdError('Choose what kind of order and what to order.')
    order = _new_order(visit, by, doctor, kind, name, (instructions or '').strip()[:160])
    _audit('ED_ORDER', visit, by, order=str(order.id), item=name, verbal=order.is_verbal, doctor=str(doctor.pk))
    links.link_orders(visit, by, doctor, [order])   # phase 4: STAT to Lab / Pharmacy
    return order


@transaction.atomic
def apply_order_set(visit, by, order_set, verbal_from=None, skip=()):
    """Every item of an order set as orders (nurse tasks) in one tap, leaving out the `skip` item ids."""
    _open(visit)
    doctor = _prescriber(by, verbal_from)
    if not order_set.is_active:
        raise EdError(f'Order set {order_set.name} is switched off.')
    skip = {str(i) for i in skip}
    orders = [_new_order(visit, by, doctor, i.kind, i.name, i.instructions, order_set)
              for i in order_set.items.all() if str(i.id) not in skip]
    if not orders:
        raise EdError('Nothing left to order from this set.')
    _audit('ED_ORDER_SET', visit, by, set=order_set.code, items=[o.name for o in orders], verbal=doctor.pk != by.pk,
           doctor=str(doctor.pk))
    links.link_orders(visit, by, doctor, orders)
    return orders


def _locked(order):
    order = EdOrder.objects.select_for_update().select_related('visit').get(pk=order.pk)
    if order.status != OrderStatus.ORDERED:
        raise EdError(f'{order.name} is already {order.get_status_display().lower()}.')
    return order


@transaction.atomic
def complete_order(order, by, note=''):
    """The nurse's tick: given / sample sent / done."""
    order = _locked(order)
    order.status, order.done_by, order.done_at = OrderStatus.DONE, by, timezone.now()
    order.done_note = (note or '').strip()[:160]
    order.save(update_fields=['status', 'done_by', 'done_at', 'done_note'])
    _audit('ED_ORDER_DONE', order.visit, by, order=str(order.id), item=order.name, note=order.done_note)
    if order.kind == OrderKind.LAB:
        links.collect_sample(order, by)   # the sample left the bedside: the Lab sees it collected
    from .bill import charge_procedure
    charge_procedure(order, by)
    return order


@transaction.atomic
def cancel_order(order, by, reason):
    """Stop an order that has not been carried out: a doctor or the in-charge, with a reason."""
    order = _locked(order)
    if by.role != RoleType.DOCTOR and by.role not in IN_CHARGE:
        raise EdError('Only a doctor or the ED in-charge can cancel an order.')
    reason = (reason or '').strip()
    if not reason:
        raise EdError('Say why the order is cancelled.')
    order.status, order.cancelled_by, order.cancel_reason = OrderStatus.CANCELLED, by, reason[:160]
    order.save(update_fields=['status', 'cancelled_by', 'cancel_reason'])
    _audit('ED_ORDER_CANCELLED', order.visit, by, order=str(order.id), item=order.name, reason=reason)
    links.cancel_lab(order, reason, by)   # not drawn yet: the Lab drops it too
    return order


@transaction.atomic
def ack_critical(order, by):
    """The ED doctor has seen a critical lab result (the Lab's own read-back call-back stays as it is)."""
    order = EdOrder.objects.select_for_update().select_related('visit', 'lab_order').get(pk=order.pk)
    if not (order.lab_order_id and links.link_json(order)['critical']):
        raise EdError('This order has no critical result.')
    if order.critical_ack_at:
        raise EdError('This critical result is already acknowledged.')
    order.critical_ack_at, order.critical_ack_by = timezone.now(), by
    order.save(update_fields=['critical_ack_at', 'critical_ack_by'])
    _audit('ED_CRITICAL_ACK', order.visit, by, order=str(order.id), lab_order=order.lab_order.order_number)
    return order


@transaction.atomic
def cosign(order, by):
    """The doctor who gave a verbal order signs it; once it is overdue the in-charge may sign it off (escalation)."""
    order = EdOrder.objects.select_for_update().select_related('visit').get(pk=order.pk)
    if not order.is_verbal:
        raise EdError('Only verbal orders need a co-sign.')
    if order.cosigned_at:
        raise EdError('This verbal order is already co-signed.')
    overdue = order.cosign_due_at and timezone.now() > order.cosign_due_at
    if by.pk != order.ordered_by_id and not (overdue and by.role in IN_CHARGE):
        raise EdError('Only the doctor who gave this verbal order can co-sign it.')
    order.cosigned_at = timezone.now()
    order.save(update_fields=['cosigned_at'])
    _audit('ED_COSIGN', order.visit, by, order=str(order.id), item=order.name, escalated=by.pk != order.ordered_by_id)
    return order


def cosign_queue(user):
    """Verbal orders waiting for a co-sign: the doctor's own, or every overdue one for the in-charge."""
    qs = EdOrder.objects.filter(is_verbal=True, cosigned_at__isnull=True).select_related(
        'visit', 'visit__patient', 'ordered_by', 'received_by', 'done_by', 'order_set')
    if user.role in IN_CHARGE:
        return qs.filter(cosign_due_at__lt=timezone.now())
    return qs.filter(ordered_by=user)


def add_note(visit, by, kind, text):
    _open(visit)
    text = (text or '').strip()
    if not text:
        raise EdError('Write the note.')
    if by.role != RoleType.DOCTOR:
        kind = NoteKind.NURSING  # assessment, progress and procedure notes are the doctor's
    elif kind not in NoteKind.values:
        kind = NoteKind.PROGRESS
    note = EdNote.objects.create(visit=visit, kind=kind, text=text, written_by=by)
    _audit('ED_NOTE', visit, by, kind=kind)
    return note


def record_vitals(visit, by, **data):
    _open(visit)
    vitals = _vitals(data)
    if all(v is None for v in vitals.values()):
        raise EdError('Enter at least one reading.')
    return EdVitals.objects.create(visit=visit, recorded_by=by, **vitals)


def _who(u):
    return (u.get_full_name() or u.email) if u else None


def order_json(o, now=None):
    now = now or timezone.now()
    return {
        'id': str(o.id), 'kind': o.kind, 'name': o.name, 'instructions': o.instructions, 'status': o.status,
        'orderSet': o.order_set.name if o.order_set_id else None, 'doctor': _who(o.ordered_by),
        'doctorId': str(o.ordered_by_id), 'orderedAt': o.ordered_at, 'isVerbal': o.is_verbal,
        'receivedBy': _who(o.received_by), 'cosignDueAt': o.cosign_due_at, 'cosignedAt': o.cosigned_at,
        'cosignOverdue': bool(o.is_verbal and not o.cosigned_at and o.cosign_due_at and now > o.cosign_due_at),
        'doneBy': _who(o.done_by), 'doneAt': o.done_at, 'doneNote': o.done_note, 'cancelReason': o.cancel_reason,
        'link': links.link_json(o), 'linkNote': o.link_note, 'criticalAckAt': o.critical_ack_at,
    }


# ---------------------------------------------------------------- the board

def _minutes(since, now):
    return int((now - since).total_seconds() // 60) if since else None


def timers(visit, now=None):
    """Waiting times and how late each is: 'ok' | 'amber' (past 2/3 of target) | 'red' (past target)."""
    now = now or timezone.now()
    out = {'sinceArrival': _minutes(visit.arrived_at, now), 'flag': 'ok', 'waitingFor': None}

    def grade(waited, target):
        if waited is None:
            return 'ok'
        if waited >= target:
            return 'red'
        return 'amber' if waited >= target * 2 / 3 else 'ok'

    if visit.state == VisitState.ARRIVED:
        out['waitingFor'] = 'triage'
        out['flag'] = grade(out['sinceArrival'], TRIAGE_TARGET)
    elif not visit.seen_at and visit.triage_category:
        target = DOCTOR_TARGET[visit.triage_category]
        out['waitingFor'] = 'doctor'
        out['doctorDueIn'] = target - out['sinceArrival']
        out['flag'] = 'red' if target == 0 else grade(out['sinceArrival'], target)
    return out


def visit_json(v, now=None, work=None):
    from .disposition import disposition_json, disposition_of
    p = v.patient
    work = work if work is not None else _work([v.id]).get(v.id, {})
    return {
        'tasks': work.get('tasks', 0), 'cosignPending': work.get('cosign', 0), 'critical': work.get('critical', 0),
        'id': str(v.id), 'edNumber': v.ed_number, 'state': v.state, 'arrivalMode': v.arrival_mode,
        'arrivedAt': v.arrived_at, 'triagedAt': v.triaged_at, 'seenAt': v.seen_at,
        'patient': {'id': str(p.id), 'uhid': p.uhid, 'name': f'{p.first_name} {p.last_name}'.strip(), 'gender': p.gender,
                    'dateOfBirth': p.date_of_birth, 'isTemporary': p.is_temporary, 'allergies': p.allergies},
        'chiefComplaint': v.chief_complaint, 'triageCategory': v.triage_category or None, 'isMlc': v.is_mlc,
        'bed': {'id': str(v.bed.id), 'code': v.bed.code} if v.bed_id else None,
        'doctor': (v.attending_doctor.get_full_name() or v.attending_doctor.email) if v.attending_doctor_id else None,
        'doctorId': str(v.attending_doctor_id) if v.attending_doctor_id else None,
        'ambulance': {'provider': v.ambulance_provider, 'vehicle': v.ambulance_vehicle, 'handover': v.handover_note}
        if v.arrival_mode == ArrivalMode.AMBULANCE else None,
        'referredFrom': v.referred_from, 'attendant': {'name': v.attendant_name, 'phone': v.attendant_phone},
        'timers': timers(v, now),
        'disposition': disposition_json(disposition_of(v)),
        'mlc': _mlc(v) if v.is_mlc else None,
        'mciTag': v.mci_tag or None,
    }


def _mci():
    from .mci import active_event, event_json
    return event_json(active_event())


def _divert():
    from .mci import active_divert, divert_json
    return divert_json(active_divert())


def _mlc(v):
    from .legal import legal_of
    rec = legal_of(v)
    return {'number': rec.mlc_number, 'intimated': bool(rec.intimated_at)} if rec else {'number': None, 'intimated': False}


def _work(visit_ids):
    """{visit id: {'tasks': open nurse tasks, 'cosign': unsigned verbal orders}}."""
    out = {}
    for o in EdOrder.objects.filter(visit_id__in=visit_ids).exclude(status=OrderStatus.CANCELLED).only(
            'visit_id', 'status', 'is_verbal', 'cosigned_at'):
        w = out.setdefault(o.visit_id, {'tasks': 0, 'cosign': 0})
        w['tasks'] += o.status == OrderStatus.ORDERED
        w['cosign'] += o.is_verbal and not o.cosigned_at
    for visit_id, n in links.unacked_critical(visit_ids).items():
        out.setdefault(visit_id, {'tasks': 0, 'cosign': 0})['critical'] = n
    return out


def board():
    now = timezone.now()
    visits = list(EdVisit.objects.filter(state__in=OPEN_STATES).select_related(
        'patient', 'bed', 'attending_doctor', 'disposition__decided_by', 'disposition__admission_advice', 'legal'))
    work = _work([v.id for v in visits])
    by_bed = {v.bed_id: v for v in visits if v.bed_id}
    beds = [{'id': str(b.id), 'code': b.code, 'name': b.name, 'bayType': b.bay_type, 'status': b.status,
             'visit': visit_json(by_bed[b.id], now, work.get(by_bed[b.id].id, {})) if b.id in by_bed else None}
            for b in EdBed.objects.filter(is_active=True)]
    waiting = [visit_json(v, now, work.get(v.id, {})) for v in visits if not v.bed_id]
    rank = {c: i for i, c in enumerate(TriageCategory.values)}
    waiting.sort(key=lambda v: (rank.get(v['triageCategory'], -1) if v['triageCategory'] else -1, v['arrivedAt']))
    alerts = OpdEmergencyAlert.objects.filter(status='ACTIVE', location__startswith='Emergency').order_by('-raised_at')
    return {
        'beds': beds, 'waiting': waiting,
        'codeBlue': [{'id': str(a.id), 'location': a.location, 'patientName': a.patient_name, 'condition': a.condition,
                      'raisedAt': a.raised_at} for a in alerts],
        'counts': {
            'open': len(visits),
            'waitingTriage': sum(1 for v in visits if v.state == VisitState.ARRIVED),
            'waitingDoctor': sum(1 for v in visits if v.triage_category and not v.seen_at and v.state != VisitState.BROUGHT_DEAD),
            'breaches': sum(1 for v in visits if timers(v, now)['flag'] == 'red'),
            'bedsFree': sum(1 for b in beds if b['status'] == BedStatus.AVAILABLE),
            'bedsTotal': len(beds),
            'tasks': sum(w['tasks'] for w in work.values()),
            'mlcPending': sum(1 for v in visits if v.is_mlc and not getattr(getattr(v, 'legal', None), 'intimated_at', None)),
            'awaitingBed': sum(1 for v in visits if v.state == VisitState.DISPOSITION_DECIDED
                               and getattr(getattr(v, 'disposition', None), 'kind', None) == 'ADMITTED'),
            'critical': sum(w.get('critical', 0) for w in work.values()),
            'cosignOverdue': EdOrder.objects.filter(is_verbal=True, cosigned_at__isnull=True,
                                                    cosign_due_at__lt=now).count(),
        },
        'serverTime': now,
        'mci': _mci(), 'divert': _divert(),
        'arrivals24h': EdVisit.objects.filter(arrived_at__gte=now - timedelta(hours=24)).count(),
    }
