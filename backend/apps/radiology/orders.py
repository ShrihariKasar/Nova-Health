"""Radiology phase 2: orders, registration, scheduling and billing.

Order → (slot booked for CT / MRI / USG, or an X-ray queue token) → check-in. Check-in needs Billing to have cleared
the charge (pay-first for OPD and walk-ins), an admitted patient (IPD running bill), or an authorised, audited
emergency exception; an emergency is never held back by payment alone. Radiology never creates patients or payments:
the charge goes to Billing (department RADIOLOGY) and a cancelled paid study becomes a Billing refund request.

Every step is audited (entity "RadiologyOrder"). Rules are checked here, never in the browser."""
import datetime
import re
from decimal import Decimal

from django.db import IntegrityError, transaction
from django.db.models import Max, Q
from django.utils import timezone

from apps.accounts.models import RoleType
from apps.audit.models import AuditLog
from .models import (
    BookingStatus, Machine, MachineStatus, OrderPriority, OrderSource, OrderStatus, RadiologyBooking, RadiologyOrder, Study,
)
from .permissions import ADMINS, role

DESK = {RoleType.RADIOLOGY_FRONT_DESK} | ADMINS
EXCEPTION_AUTHORITY = {RoleType.RADIOLOGIST} | ADMINS      # who may let an emergency be scanned before payment
QUEUE_MODALITIES = {'XR'}                                  # X-ray works from a queue; CT, MRI and USG book slots
OPEN = (OrderStatus.ORDERED, OrderStatus.SCHEDULED, OrderStatus.QUEUED)


def _name(u):
    return (u.get_full_name() or u.username) if u else None


def _audit(actor, action, order, **details):
    AuditLog.objects.create(action=f'RADIOLOGY_{action}', entity_name='RadiologyOrder', entity_id=str(order.id), performed_by=actor,
                            details={'department': 'RADIOLOGY', 'accession': order.accession_number, 'patient': order.patient.uhid,
                                     'study': order.study.code, **details})


def _need(user, roles, what):
    if role(user) not in roles:
        raise PermissionError(f'Your role cannot {what}.')


def _reason(text, what='the reason'):
    text = (text or '').strip()
    if len(text) < 5:
        raise ValueError(f'Give {what} (at least 5 characters).')
    return text[:255]


def _accession():
    from apps.organization.numbering import next_doc
    return next_doc(RadiologyOrder, 'accession_number', f'RAD-{timezone.localdate():%y%m}-', width=5)


def _study(study_id):
    s = Study.objects.select_related('modality').filter(Q(id=study_id) if re.fullmatch(r'[0-9a-fA-F-]{36}', str(study_id or '')) else Q(code__iexact=str(study_id or ''))).first()
    if not s or not s.is_active:
        raise ValueError('That study is not in the catalogue (or cannot be ordered now).')
    return s


def _priority(p):
    p = str(p or OrderPriority.ROUTINE).upper()
    if p not in OrderPriority.values:
        raise ValueError('Priority must be ROUTINE, URGENT or STAT.')
    return p


def _new_order(actor, patient, study, source, priority, **kw):
    for _ in range(3):
        try:
            with transaction.atomic():
                o = RadiologyOrder.objects.create(accession_number=_accession(), patient=patient, study=study, source=source,
                                                  priority=priority, ordered_by=actor, **kw)
            break
        except IntegrityError:   # two desks numbering at once: take the next number
            continue
    else:
        raise ValueError('Could not number the order; try again.')
    from apps.billing.services import DepartmentChargeIntegrationService
    DepartmentChargeIntegrationService.emit_radiology_charge(o)
    _audit(actor, 'ORDER_CREATED', o, source=source, priority=priority)
    return o


# ---------------------------------------------------------------- ordering

@transaction.atomic
def order_from_visit(actor, visit_id, studies, priority='ROUTINE', indication=''):
    """The OPD doctor (or their assistant) orders imaging from the consultation. Ordering the same study twice on the
    same visit returns the existing order, so a retry never creates a second order or a second charge."""
    from apps.opd.models import CLOSED_STATUSES, OpdVisit
    from apps.opd.services import doctor_authority
    from rest_framework.exceptions import PermissionDenied as DrfDenied
    visit = OpdVisit.objects.select_for_update().select_related('doctor__user', 'patient').get(id=visit_id)
    try:
        on_behalf = doctor_authority(actor, visit.doctor)
    except DrfDenied as e:
        raise PermissionError(str(e.detail))
    if visit.status in CLOSED_STATUSES:
        raise ValueError('This visit is closed.')
    if not studies:
        raise ValueError('Choose at least one study.')
    priority = _priority(priority)
    clinician = _name(visit.doctor.user) if visit.doctor_id else _name(actor)
    out = []
    for sid in studies:
        study = _study(sid)
        existing = RadiologyOrder.objects.filter(visit_id=str(visit.id), study=study).exclude(status=OrderStatus.CANCELLED).first()
        if existing:
            out.append((existing, False))
            continue
        note = (indication or '').strip() + (f' [entered by {_name(actor)} for the doctor]' if on_behalf else '')
        out.append((_new_order(actor, visit.patient, study, OrderSource.OPD, priority, visit_id=str(visit.id),
                               requesting_clinician=f'Dr. {clinician}' if clinician and not clinician.startswith('Dr') else (clinician or ''),
                               indication=note[:2000]), True))
    return out


@transaction.atomic
def order_from_ward(actor, admission, study_id, priority='ROUTINE', indication='', portable=False, doctor=None):
    """An IPD ward orders imaging for an admitted patient (apps/ipd/radiology_link.py). The study must be in the
    catalogue; the same open study is not ordered twice for the admission. Billing: the charge is raised as for every
    order, and the running bill carries it (payment shows IPD, so check-in is not held)."""
    from apps.ipd.models import IN_HOSPITAL_STATUSES
    if admission.status not in IN_HOSPITAL_STATUSES:
        raise ValueError(f'{admission.admission_number} is not an active admission.')
    study = _study(study_id)
    if RadiologyOrder.objects.filter(patient=admission.patient, study=study, source=OrderSource.IPD, status__in=OPEN).exists():
        raise ValueError(f'{study.name} is already ordered and not yet reported for this admission.')
    bed = admission.bed.bed_number if admission.bed else '—'
    ward = admission.current_ward.name if admission.current_ward else 'ward'
    clinician = _name(doctor.user) if doctor else _name(actor)
    where = f"IPD {admission.admission_number} · {ward} · bed {bed}" + (' · PORTABLE (bedside)' if portable else '')
    return _new_order(actor, admission.patient, study, OrderSource.IPD, _priority(priority),
                      requesting_clinician=(clinician if clinician.startswith('Dr') else f'Dr. {clinician}')[:150],
                      indication=f"{(indication or '').strip()} [{where}]".strip()[:2000])


@transaction.atomic
def order_walk_in(actor, d):
    """Front desk, from an outside prescription: the patient must already be registered (Reception owns patients)."""
    from apps.patients.models import Patient
    _need(actor, DESK, 'register outside prescriptions')
    pid, uhid = str(d.get('patientId') or ''), str(d.get('uhid') or '').strip()
    by = Q(id=pid) if re.fullmatch(r'[0-9a-fA-F-]{36}', pid) else Q(uhid__iexact=uhid) if uhid else None
    patient = Patient.objects.filter(by, is_deleted=False).first() if by is not None else None
    if not patient:
        raise ValueError('Find the patient first: Reception registers new patients.')
    study = _study(d.get('studyId') or d.get('studyCode'))
    doctor = str(d.get('referringDoctor') or '').strip()
    reg = str(d.get('referringRegistrationNo') or '').strip()
    if len(doctor) < 3:
        raise ValueError("Give the referring doctor's name.")
    if len(reg) < 3:
        raise ValueError("Give the referring doctor's registration number.")
    try:
        rx_date = datetime.date.fromisoformat(str(d.get('prescriptionDate') or '')[:10])
    except ValueError:
        raise ValueError('Give the date on the prescription.')
    if rx_date > timezone.localdate():
        raise ValueError('The prescription date cannot be in the future.')
    if RadiologyOrder.objects.filter(patient=patient, study=study, source=OrderSource.WALK_IN, status__in=OPEN,
                                     prescription_date=rx_date, referring_registration_no__iexact=reg).exists():
        raise ValueError(f'This prescription is already registered for {study.name}.')
    return _new_order(actor, patient, study, OrderSource.WALK_IN, _priority(d.get('priority')), requesting_clinician=doctor[:150],
                      referring_registration_no=reg[:80], prescription_date=rx_date, indication=str(d.get('indication') or '').strip()[:2000])


# ---------------------------------------------------------------- billing

def payment(order, charges=None, admitted=None):
    """PAID · PENDING · EXCEPTION · IPD · CANCELLED · NO_CHARGE (with the amount)."""
    from apps.billing.models import BillableChargeItem, ChargeItemStatus, InvoiceStatus
    if charges is None:
        charges = list(BillableChargeItem.objects.filter(department='RADIOLOGY', source_reference_id=str(order.id)).select_related('invoice'))
    live = [c for c in charges if c.status != ChargeItemStatus.CANCELLED]
    amount = sum((c.total_amount for c in live), Decimal('0'))
    if order.status == OrderStatus.CANCELLED:
        return {'state': 'CANCELLED', 'amount': str(amount), 'refund': order.refund_reference or None}
    if not live:
        return {'state': 'NO_CHARGE', 'amount': '0'}
    if all(c.invoice_id and c.invoice.status in (InvoiceStatus.PAID, InvoiceStatus.CREDIT_AUTHORIZED) for c in live):
        return {'state': 'PAID', 'amount': str(amount), 'invoice': live[0].invoice.invoice_number}
    if admitted if admitted is not None else _admitted(order.patient_id):
        return {'state': 'IPD', 'amount': str(amount)}
    if order.exception_at:
        return {'state': 'EXCEPTION', 'amount': str(amount), 'by': _name(order.exception_by), 'reason': order.exception_reason}
    return {'state': 'PENDING', 'amount': str(amount)}


def _admitted(patient_id):
    from apps.ipd.models import InpatientAdmission
    from apps.ipd.models import IN_HOSPITAL_STATUSES
    return InpatientAdmission.objects.filter(patient_id=patient_id, status__in=IN_HOSPITAL_STATUSES).exists()


@transaction.atomic
def emergency_exception(actor, order_id, reason):
    _need(actor, EXCEPTION_AUTHORITY, 'authorise an emergency exception')
    o = RadiologyOrder.objects.select_for_update().select_related('patient', 'study').get(id=order_id)
    if o.status not in OPEN:
        raise ValueError('Only an open order can get an emergency exception.')
    if o.exception_at:
        raise ValueError('This order already has an emergency exception.')
    if o.priority == OrderPriority.ROUTINE:
        raise ValueError('Emergency exceptions are for URGENT or STAT orders; raise the priority first if it is an emergency.')
    if o.ordered_by_id == actor.id and role(actor) not in ADMINS:
        raise PermissionError('Someone other than the person who ordered the study must authorise the exception.')
    o.exception_by, o.exception_at, o.exception_reason = actor, timezone.now(), _reason(reason, 'the clinical reason')
    o.save(update_fields=['exception_by', 'exception_at', 'exception_reason'])
    _audit(actor, 'EMERGENCY_EXCEPTION', o, reason=o.exception_reason)
    return o


# ---------------------------------------------------------------- scheduling

def _lock_open(order_id):
    o = RadiologyOrder.objects.select_for_update().select_related('patient', 'study__modality').get(id=order_id)
    if o.status not in OPEN:
        raise ValueError(f'This order is {o.get_status_display().lower()}.')
    return o


def _when(v):
    try:
        dt = datetime.datetime.fromisoformat(str(v))
    except (TypeError, ValueError):
        raise ValueError('Choose the slot time.')
    return timezone.make_aware(dt) if timezone.is_naive(dt) else dt


@transaction.atomic
def book(actor, order_id, machine_id, starts_at, note=''):
    """Book (or move) the slot. No machine and no patient is ever double-booked; the old slot stays in the history."""
    _need(actor, DESK, 'book slots')
    o = _lock_open(order_id)
    if o.study.modality_id in QUEUE_MODALITIES:
        raise ValueError('X-ray works from the queue: give the patient a queue token instead.')
    m = Machine.objects.select_for_update().filter(id=machine_id).first()   # one booking at a time per machine
    if not m or m.modality_id != o.study.modality_id:
        raise ValueError(f'Choose a {o.study.modality.name} machine.')
    if m.status != MachineStatus.IN_SERVICE:
        raise ValueError(f'{m.code} is {m.get_status_display().lower()}: choose another machine.')
    start = _when(starts_at)
    if start < timezone.now() - datetime.timedelta(minutes=15):
        raise ValueError('That slot is in the past.')
    end = start + datetime.timedelta(minutes=o.study.duration_minutes)
    clash = RadiologyBooking.objects.filter(status=BookingStatus.BOOKED, starts_at__lt=end, ends_at__gt=start)
    if clash.filter(machine=m).exclude(order=o).exists():
        raise ValueError(f'{m.code} is already booked at that time.')
    if clash.filter(order__patient=o.patient).exclude(order=o).exists():
        raise ValueError('The patient already has another scan booked at that time.')
    old = list(RadiologyBooking.objects.select_for_update().filter(order=o, status=BookingStatus.BOOKED))
    for b in old:
        b.status = BookingStatus.MOVED
        b.save(update_fields=['status'])
    if old and len((note or '').strip()) < 5:
        raise ValueError('Say why the slot is moved (at least 5 characters).')
    b = RadiologyBooking.objects.create(order=o, machine=m, starts_at=start, ends_at=end, booked_by=actor, note=(note or '').strip()[:255])
    o.status = OrderStatus.SCHEDULED
    o.save(update_fields=['status'])
    _audit(actor, 'SLOT_MOVED' if old else 'SLOT_BOOKED', o, machine=m.code, starts_at=start.isoformat(),
           previous=[x.starts_at.isoformat() for x in old], note=b.note)
    return b


@transaction.atomic
def queue(actor, order_id, day=None):
    _need(actor, DESK, 'issue queue tokens')
    o = _lock_open(order_id)
    if o.study.modality_id not in QUEUE_MODALITIES:
        raise ValueError(f'{o.study.modality.name} studies are booked into slots.')
    if o.queue_token:
        raise ValueError(f'The patient already has token {o.queue_token}.')
    day = datetime.date.fromisoformat(str(day)[:10]) if day else timezone.localdate()
    if day < timezone.localdate():
        raise ValueError('Queue tokens are for today or a later day.')
    for _ in range(3):
        try:
            with transaction.atomic():
                o.queue_date = day
                o.queue_token = (RadiologyOrder.objects.filter(queue_date=day).aggregate(n=Max('queue_token'))['n'] or 0) + 1
                o.status = OrderStatus.QUEUED
                o.save(update_fields=['queue_date', 'queue_token', 'status'])
            break
        except IntegrityError:
            continue
    else:
        raise ValueError('Could not issue a token; try again.')
    _audit(actor, 'QUEUE_TOKEN', o, day=day.isoformat(), token=o.queue_token)
    return o


@transaction.atomic
def check_in(actor, order_id):
    """The patient is at Radiology. Pay-first (or IPD / emergency exception); walk-ins need their prescription on file."""
    from apps.documents.models import StoredFile
    _need(actor, DESK, 'check patients in')
    o = _lock_open(order_id)
    if o.status == OrderStatus.ORDERED and o.priority != OrderPriority.STAT:
        raise ValueError('Book a slot or issue a queue token first (only STAT orders go straight in).')
    if o.source == OrderSource.WALK_IN and not StoredFile.objects.filter(owner_type='radiology.order', owner_id=str(o.id), kind='PRESCRIPTION',
                                                                        withdrawn_at__isnull=True).exists():
        raise ValueError('Upload the outside prescription before checking the patient in.')
    from .safety import safety_state
    safe = safety_state(o)
    if safe['status'] == 'OPEN':
        missing = [i['label'] for i in safe['items'] if not i['ok']]
        raise ValueError(f"Safety checks are not cleared: {'; '.join(missing)}.")
    pay = payment(o)
    if pay['state'] not in ('PAID', 'IPD', 'EXCEPTION', 'NO_CHARGE'):
        raise ValueError(f"Billing has not cleared ₹{pay['amount']}: send the patient to the cash counter "
                         '(an emergency can be let through by an authorised exception).')
    o.status, o.arrived_at, o.arrived_by = OrderStatus.ARRIVED, timezone.now(), actor
    o.save(update_fields=['status', 'arrived_at', 'arrived_by'])
    _audit(actor, 'CHECKED_IN', o, payment=pay['state'], safety=safe['status'])
    return o


@transaction.atomic
def cancel(actor, order_id, reason):
    """Unpaid: the Billing charge is released. Paid: a refund request goes to Billing (its rules approve it)."""
    from apps.billing.models import BillableChargeItem, ChargeItemStatus, InvoiceItem
    from apps.billing.services import RefundWorkflowService
    _need(actor, DESK, 'cancel orders')
    reason = _reason(reason)
    o = RadiologyOrder.objects.select_for_update().select_related('patient', 'study').get(id=order_id)
    if o.status not in OPEN + (OrderStatus.ARRIVED,):
        raise ValueError(f'This order is {o.get_status_display().lower()}.')
    refund = None
    for c in BillableChargeItem.objects.select_for_update().filter(department='RADIOLOGY', source_reference_id=str(o.id)).select_related('invoice'):
        if c.status in (ChargeItemStatus.PENDING, ChargeItemStatus.AWAITING_APPROVAL):
            c.status = ChargeItemStatus.CANCELLED
            c.save(update_fields=['status'])
        elif c.invoice_id and c.invoice.paid > 0:
            line = InvoiceItem.objects.filter(invoice_id=c.invoice_id, source_reference_id=str(o.id)).first()
            refund = RefundWorkflowService.initiate_refund_request(
                invoice_id=c.invoice_id, amount=min(line.total if line else c.total_amount, c.invoice.paid),
                reason=f'Radiology study cancelled ({o.accession_number}): {reason}'[:255], requested_by=actor,
                item_ids=[str(line.id)] if line else None)
    RadiologyBooking.objects.filter(order=o, status=BookingStatus.BOOKED).update(status=BookingStatus.CANCELLED)
    o.status, o.cancelled_by, o.cancelled_at, o.cancel_reason = OrderStatus.CANCELLED, actor, timezone.now(), reason
    o.refund_reference = (getattr(refund, 'refund_number', '') or '') if refund else ''
    o.save(update_fields=['status', 'cancelled_by', 'cancelled_at', 'cancel_reason', 'refund_reference'])
    _audit(actor, 'ORDER_CANCELLED', o, reason=reason, refund=o.refund_reference or None)
    return o


# ---------------------------------------------------------------- reading

def _age(dob):
    # D6: one rule everywhere; no age for a blank, future or over-120 birth date (apps/patients/age.py)
    from apps.patients.age import age_from_dob
    return age_from_dob(dob)


def order_dict(o, pay, booking=None):
    p = o.patient
    return {
        'id': str(o.id), 'accession': o.accession_number, 'status': o.status, 'statusLabel': o.get_status_display(),
        'priority': o.priority, 'source': o.source,
        'patient': {'id': str(p.id), 'uhid': p.uhid, 'name': f'{p.first_name} {p.last_name}'.strip(), 'gender': p.gender,
                    'age': _age(p.date_of_birth), 'phone': p.phone_number},
        'study': {'id': str(o.study_id), 'code': o.study.code, 'name': o.study.name, 'modality': o.study.modality_id,
                  'preparation': o.study.preparation, 'durationMinutes': o.study.duration_minutes, 'contrast': o.study.contrast,
                  'pndt': o.study.pndt},
        'indication': o.indication, 'requestingClinician': o.requesting_clinician, 'referringRegistrationNo': o.referring_registration_no,
        'prescriptionDate': o.prescription_date.isoformat() if o.prescription_date else None, 'visitId': o.visit_id or None,
        'orderedBy': _name(o.ordered_by), 'orderedAt': o.ordered_at.isoformat(),
        'booking': {'id': str(booking.id), 'machine': booking.machine.code, 'machineId': str(booking.machine_id),
                    'startsAt': booking.starts_at.isoformat(), 'endsAt': booking.ends_at.isoformat()} if booking else None,
        'queue': {'date': o.queue_date.isoformat(), 'token': o.queue_token} if o.queue_token else None,
        'arrivedAt': o.arrived_at.isoformat() if o.arrived_at else None,
        'exception': {'by': _name(o.exception_by), 'at': o.exception_at.isoformat(), 'reason': o.exception_reason} if o.exception_at else None,
        'cancelled': {'by': _name(o.cancelled_by), 'at': o.cancelled_at.isoformat(), 'reason': o.cancel_reason,
                      'refund': o.refund_reference or None} if o.cancelled_at else None,
        'payment': pay,
    }


def worklist(day=None, include_open=True):
    """Orders for a day (booked, queued, arrived or ordered that day), plus every open order not yet scheduled."""
    from apps.billing.models import BillableChargeItem
    from apps.ipd.models import InpatientAdmission
    day = datetime.date.fromisoformat(str(day)[:10]) if day else timezone.localdate()
    start = timezone.make_aware(datetime.datetime.combine(day, datetime.time.min))
    end = start + datetime.timedelta(days=1)
    booked = RadiologyBooking.objects.filter(status=BookingStatus.BOOKED, starts_at__gte=start, starts_at__lt=end).values_list('order_id', flat=True)
    q = (Q(id__in=list(booked)) | Q(queue_date=day) | Q(ordered_at__gte=start, ordered_at__lt=end) | Q(arrived_at__gte=start, arrived_at__lt=end)
         | Q(report__signed_at__gte=start, report__signed_at__lt=end))   # phase 6: reports ready for handover
    if include_open:
        q |= Q(status=OrderStatus.ORDERED)
    orders = list(RadiologyOrder.objects.filter(q).select_related('patient', 'study', 'ordered_by', 'exception_by', 'cancelled_by').distinct())
    ids = [str(o.id) for o in orders]
    charges = {}
    for c in BillableChargeItem.objects.filter(department='RADIOLOGY', source_reference_id__in=ids).select_related('invoice'):
        charges.setdefault(c.source_reference_id, []).append(c)
    bookings = {b.order_id: b for b in RadiologyBooking.objects.filter(order_id__in=[o.id for o in orders], status=BookingStatus.BOOKED).select_related('machine')}
    admitted = set(InpatientAdmission.objects.filter(patient_id__in=[o.patient_id for o in orders], status='ADMITTED').values_list('patient_id', flat=True))
    from .safety import safety_state
    rows = []
    for o in orders:
        r = order_dict(o, payment(o, charges.get(str(o.id), []), o.patient_id in admitted), bookings.get(o.id))
        r['safetyStatus'] = safety_state(o)['status'] if o.status != OrderStatus.CANCELLED else None
        rows.append(r)
    rank = {OrderPriority.STAT: 0, OrderPriority.URGENT: 1, OrderPriority.ROUTINE: 2}
    rows.sort(key=lambda r: (r['status'] == OrderStatus.CANCELLED, rank[r['priority']], (r['booking'] or {}).get('startsAt') or r['orderedAt']))
    return {'date': day.isoformat(), 'orders': rows}


def order_detail(order_id):
    o = RadiologyOrder.objects.select_related('patient', 'study', 'ordered_by', 'exception_by', 'cancelled_by').get(id=order_id)
    current = o.bookings.filter(status=BookingStatus.BOOKED).select_related('machine').first()
    d = order_dict(o, payment(o), current)
    from .safety import safety_state
    from .scans import scans_of
    d['safety'] = safety_state(o)
    d['scans'] = scans_of(o)
    from .reporting import finding_dict, report_dict
    d['report'] = report_dict(getattr(o, 'report', None)) if hasattr(o, 'report') else None
    d['criticalFinding'] = finding_dict(o.critical_finding) if hasattr(o, 'critical_finding') else None
    from .delivery import current_pdf, deliveries
    d['deliveries'] = deliveries(o)
    pdf = current_pdf(o)
    d['reportPdf'] = {'id': str(pdf.id), 'version': pdf.version} if pdf else None
    d['verifyCode'] = o.report.verify_code if hasattr(o, 'report') else None
    d['bookingHistory'] = [{'machine': b.machine.code, 'startsAt': b.starts_at.isoformat(), 'status': b.status, 'note': b.note,
                            'by': _name(b.booked_by), 'at': b.booked_at.isoformat()} for b in o.bookings.select_related('machine', 'booked_by').order_by('booked_at')]
    d['history'] = [{'action': a.action.replace('RADIOLOGY_', ''), 'by': _name(a.performed_by), 'at': a.created_at.isoformat(), 'details': a.details}
                    for a in AuditLog.objects.filter(entity_name='RadiologyOrder', entity_id=str(o.id)).select_related('performed_by').order_by('created_at')]
    return d


def day_schedule(day, modality=None):
    """Each machine's bookings for the day, for the slot calendar."""
    day = datetime.date.fromisoformat(str(day)[:10]) if day else timezone.localdate()
    start = timezone.make_aware(datetime.datetime.combine(day, datetime.time.min))
    machines = Machine.objects.exclude(status=MachineStatus.RETIRED).exclude(modality_id__in=QUEUE_MODALITIES)
    if modality:
        machines = machines.filter(modality_id=modality)
    bookings = RadiologyBooking.objects.filter(status=BookingStatus.BOOKED, starts_at__gte=start, starts_at__lt=start + datetime.timedelta(days=1),
                                               machine__in=machines).select_related('order__patient', 'order__study')
    out = []
    for m in machines.select_related('room'):
        out.append({'id': str(m.id), 'code': m.code, 'name': m.name, 'modality': m.modality_id, 'status': m.status,
                    'room': m.room.room_number if m.room_id else None,
                    'bookings': [{'orderId': str(b.order_id), 'accession': b.order.accession_number, 'startsAt': b.starts_at.isoformat(),
                                  'endsAt': b.ends_at.isoformat(), 'patient': f'{b.order.patient.first_name} {b.order.patient.last_name}'.strip(),
                                  'study': b.order.study.name} for b in bookings if b.machine_id == m.id]})
    return {'date': day.isoformat(), 'machines': out}


def catalogue():
    """What a clinician can order (any hospital staff reads it)."""
    return [{'id': str(s.id), 'code': s.code, 'name': s.name, 'modality': s.modality_id, 'contrast': s.contrast, 'pndt': s.pndt,
             'preparation': s.preparation} for s in Study.objects.filter(is_active=True, modality__is_active=True).select_related('modality')]


def visit_orders(visit_id):
    return [{'id': str(o.id), 'accession': o.accession_number, 'study': o.study.name, 'status': o.status, 'priority': o.priority}
            for o in RadiologyOrder.objects.filter(visit_id=str(visit_id)).select_related('study')]
