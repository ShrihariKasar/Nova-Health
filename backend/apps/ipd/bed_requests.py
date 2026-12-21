"""Bed requests and reservations (bed-management plan Phase 4, decisions 10 Nov 2026).

D2  The admission desk asks for a bed; the Ward Manager reserves a suitable free bed; the admission uses that
    reservation; the bed becomes occupied when the patient is admitted. The desk never reserves a bed itself.
D8  ED emergency: authorized ED staff admit straight into a free bed with a reason and the receiving IPD staff member
    (apps/ipd/views.py, admission create). It is recorded here and the Ward Manager confirms the handover afterwards.
    Never onto an occupied, reserved, dirty or maintenance bed.
D9  A reservation lasts 4 hours; the Ward Manager sees it coming up for expiry (last 30 minutes) and may extend it
    with a reason. Expired reservations free the bed, never a bed with a patient in it.

GET  /ipd/bed-requests[?patient=<id>]   live requests, pending referrals with no request yet, free beds, alerts
POST /ipd/bed-requests  {action: create, patient_id, wanted_ward_type?, wanted_bed_type?, urgency?, notes?, referral_id?}
                        {action: reserve, request_id | referral_id, bed_id}
                        {action: extend, request_id, reason}
                        {action: cancel, request_id, reason}
                        {action: confirm-handover, request_id}
Two people reserving at once: the bed and the request are locked (select_for_update) and re-checked inside the lock.
"""
from datetime import timedelta

from django.db import IntegrityError, transaction
from django.db.models import Q
from django.utils import timezone
from rest_framework.permissions import BasePermission
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.accounts.models import RoleType as R, User
from apps.organization.numbering import next_doc
from apps.organization.models import Bed, BedStatus
from apps.patients.models import Patient

from .bed_access import bed_ward_id, can_manage_bed, is_ipd_admin, managed_ward_ids
from .models import IN_HOSPITAL_STATUSES, AdmissionReferralAdvice, BedRequest, BedRequestStatus as S, InpatientAdmission
from .permissions import is_ipd_member

RESERVATION = timedelta(hours=4)
WARN_BEFORE = timedelta(minutes=30)
LIVE = (S.OPEN, S.RESERVED)
RECEPTION = (R.RECEPTIONIST, R.RECEPTION_SUPERVISOR)
REQUESTERS = RECEPTION + (R.NURSE, R.WARD_MANAGER, R.DOCTOR, R.SURGEON)
URGENCY = ('ROUTINE', 'URGENT', 'STAT_EMERGENCY')


class BedRequestError(ValueError):
    status = 400


class NotAllowed(BedRequestError):
    status = 403


def _audit(action, req, actor, **details):
    from apps.audit.models import AuditLog
    AuditLog.objects.create(action=action, entity_name='BedRequest', entity_id=str(req.id), performed_by=actor,
                            details={'request': req.request_number, 'patient': req.patient.uhid, **details})


def _reason(r):
    r = str(r or '').strip()
    if len(r) < 5:
        raise BedRequestError('Give the reason (at least 5 characters).')
    return r[:255]


def patient_in_hospital(patient):
    return InpatientAdmission.objects.filter(patient=patient, status__in=IN_HOSPITAL_STATUSES).first()


def bed_patient(bed):
    return InpatientAdmission.objects.filter(bed=bed, status__in=IN_HOSPITAL_STATUSES).first()


def _new_number():
    return next_doc(BedRequest, 'request_number', f"BR-{timezone.localtime():%Y%m%d}-", 4)


# ---------------------------------------------------------------- expiry (D9)

def expire_due(now=None):
    """Reservations past their time: the request expires and the bed is free again, unless a patient is in it."""
    now = now or timezone.now()
    done = 0
    for rid in list(BedRequest.objects.filter(status=S.RESERVED, expires_at__lte=now).values_list('id', flat=True)):
        with transaction.atomic():
            req = BedRequest.objects.select_for_update().select_related('bed', 'patient').filter(id=rid, status=S.RESERVED, expires_at__lte=now).first()
            if not req:
                continue
            bed = Bed.objects.select_for_update().get(id=req.bed_id) if req.bed_id else None
            req.status, req.closed_at, req.close_reason = S.EXPIRED, now, 'Reservation time ran out'
            req.save(update_fields=['status', 'closed_at', 'close_reason'])
            freed = False
            if bed and bed.status == BedStatus.RESERVED and not bed_patient(bed):
                bed.status = BedStatus.AVAILABLE
                bed.save(update_fields=['status', 'updated_at'])
                freed = True
            from apps.audit.models import AuditLog
            AuditLog.objects.create(action='BED_RESERVATION_EXPIRED', entity_name='BedRequest', entity_id=str(req.id), performed_by=None,
                                    details={'request': req.request_number, 'bed': bed.bed_number if bed else None, 'bed_freed': freed})
            done += 1
    return done


# ---------------------------------------------------------------- actions

@transaction.atomic
def create(actor, data, referral=None):
    if not (actor.role in REQUESTERS or is_ipd_admin(actor)):
        raise NotAllowed('Your role does not request beds.')
    patient = referral.patient if referral else Patient.objects.filter(id=data.get('patient_id')).first()
    if not patient:
        raise BedRequestError('Choose the patient.')
    adm = patient_in_hospital(patient)
    if adm:
        raise BedRequestError(f'{patient.first_name} {patient.last_name} is already admitted ({adm.admission_number}).')
    if referral is None and data.get('referral_id'):
        referral = AdmissionReferralAdvice.objects.filter(id=data.get('referral_id'), patient=patient, status='PENDING_ADMISSION').first()
    urgency = str(data.get('urgency') or (referral.priority if referral else '') or 'ROUTINE').upper()
    if urgency not in URGENCY:
        raise BedRequestError('Urgency is routine, urgent or emergency.')
    try:
        with transaction.atomic():
            req = BedRequest.objects.create(
                request_number=_new_number(), patient=patient, referral=referral, requested_by=actor, urgency=urgency,
                wanted_ward_type=str(data.get('wanted_ward_type') or (referral.recommended_ward_type if referral else '') or '')[:60],
                wanted_bed_type=str(data.get('wanted_bed_type') or '')[:50], notes=str(data.get('notes') or '').strip()[:255])
    except IntegrityError:
        raise BedRequestError(f'{patient.first_name} {patient.last_name} already has a bed request waiting.')
    _audit('BED_REQUESTED', req, actor, urgency=urgency, ward_type=req.wanted_ward_type)
    return req


@transaction.atomic
def reserve(actor, data):
    expire_due()
    if data.get('request_id'):
        req = BedRequest.objects.select_for_update().filter(id=data.get('request_id')).first()
        if not req:
            raise BedRequestError('That request no longer exists.')
    else:
        referral = AdmissionReferralAdvice.objects.select_for_update().filter(id=data.get('referral_id'), status='PENDING_ADMISSION').first()
        if not referral:
            raise BedRequestError('That referral is no longer waiting.')
        req = BedRequest.objects.select_for_update().filter(patient=referral.patient, status__in=LIVE).first() or create(actor, {}, referral=referral)
    if req.status != S.OPEN:
        raise BedRequestError(f'{req.request_number} is {req.get_status_display().lower()}, not waiting for a bed.')
    bed = Bed.objects.select_for_update().select_related('room').filter(id=data.get('bed_id')).first()   # one reservation per bed
    if not bed:
        raise BedRequestError('Choose a bed.')
    if not can_manage_bed(actor, bed):
        raise NotAllowed(f'{bed.bed_number} is not in a ward you manage.')
    if bed.status != BedStatus.AVAILABLE or bed_patient(bed):
        raise BedRequestError(f'{bed.bed_number} is {bed.get_status_display().lower()}: choose a free bed.')
    now = timezone.now()
    bed.status = BedStatus.RESERVED
    bed.save(update_fields=['status', 'updated_at'])
    req.status, req.bed, req.reserved_by, req.reserved_at, req.expires_at = S.RESERVED, bed, actor, now, now + RESERVATION
    req.save(update_fields=['status', 'bed', 'reserved_by', 'reserved_at', 'expires_at'])
    _audit('BED_RESERVED', req, actor, bed=bed.bed_number, until=req.expires_at.isoformat())
    return req


def _live(req_id, *statuses):
    req = BedRequest.objects.select_for_update().select_related('bed', 'patient').filter(id=req_id).first()
    if not req:
        raise BedRequestError('That request no longer exists.')
    if statuses and req.status not in statuses:
        raise BedRequestError(f'{req.request_number} is {req.get_status_display().lower()}.')
    return req


@transaction.atomic
def extend(actor, data):
    expire_due()
    req = _live(data.get('request_id'), S.RESERVED)
    if not can_manage_bed(actor, req.bed):
        raise NotAllowed('Only the Ward Manager of this ward (or the IPD admin) extends a reservation.')
    reason = _reason(data.get('reason'))
    now = timezone.now()
    req.expires_at = max(now, req.expires_at) + RESERVATION
    req.extensions = [*req.extensions, {'by': actor.email, 'at': now.isoformat(), 'until': req.expires_at.isoformat(), 'reason': reason}]
    req.save(update_fields=['expires_at', 'extensions'])
    _audit('BED_RESERVATION_EXTENDED', req, actor, bed=req.bed.bed_number, until=req.expires_at.isoformat(), reason=reason)
    return req


@transaction.atomic
def cancel(actor, data):
    req = _live(data.get('request_id'), *LIVE)
    allowed = req.requested_by_id == actor.id or is_ipd_admin(actor) or (
        req.bed_id and can_manage_bed(actor, req.bed)) or (req.status == S.OPEN and actor.role == R.WARD_MANAGER)
    if not allowed:
        raise NotAllowed('Only the person who asked, the Ward Manager or the IPD admin cancels this request.')
    reason = _reason(data.get('reason'))
    bed = Bed.objects.select_for_update().get(id=req.bed_id) if req.bed_id else None
    freed = False
    if bed and bed.status == BedStatus.RESERVED and not bed_patient(bed):
        bed.status = BedStatus.AVAILABLE
        bed.save(update_fields=['status', 'updated_at'])
        freed = True
    req.status, req.closed_by, req.closed_at, req.close_reason = S.CANCELLED, actor, timezone.now(), reason
    req.save(update_fields=['status', 'closed_by', 'closed_at', 'close_reason'])
    _audit('BED_REQUEST_CANCELLED', req, actor, bed=bed.bed_number if bed else None, bed_freed=freed, reason=reason)
    return req


@transaction.atomic
def confirm_handover(actor, data):
    req = _live(data.get('request_id'))
    if not req.is_emergency_override or req.handover_confirmed_at:
        raise BedRequestError('Nothing to confirm on this request.')
    if not (req.bed_id and can_manage_bed(actor, req.bed)):
        raise NotAllowed('The Ward Manager of this ward (or the IPD admin) confirms the handover.')
    req.handover_confirmed_by, req.handover_confirmed_at = actor, timezone.now()
    req.save(update_fields=['handover_confirmed_by', 'handover_confirmed_at'])
    _audit('EMERGENCY_ADMISSION_HANDOVER_CONFIRMED', req, actor, bed=req.bed.bed_number)
    return req


# ---------------------------------------------------------------- used by the admission (apps/ipd/views.py)

def reservation_for(patient, bed, request_id):
    """The reservation an admission into a reserved bed must name (locked)."""
    req = BedRequest.objects.select_for_update().filter(id=request_id, patient=patient, bed=bed, status=S.RESERVED).first() if request_id else None
    if not req:
        raise BedRequestError(f'Bed {bed.bed_number} is reserved. Admit with the reservation made for this patient.')
    if req.expires_at and req.expires_at <= timezone.now():
        raise BedRequestError(f'The reservation {req.request_number} ran out. Ask the Ward Manager to reserve again.')
    return req


def mark_used(req, admission):
    req.status, req.admission, req.used_at = S.USED, admission, timezone.now()
    req.save(update_fields=['status', 'admission', 'used_at'])
    _audit('BED_RESERVATION_USED', req, None, bed=req.bed.bed_number if req.bed_id else None, admission=admission.admission_number)


ED_ADMITTERS = (R.DOCTOR, R.NURSE, R.DEPARTMENT_ADMIN)


def can_emergency_admit(user) -> bool:
    from apps.emergency.permissions import ED_DEPARTMENT
    from apps.organization.access import is_assigned
    return bool(user and getattr(user, 'is_authenticated', False) and user.role in ED_ADMITTERS and is_assigned(user, ED_DEPARTMENT))


def record_override(actor, patient, bed, admission, reason, receiving):
    req = BedRequest.objects.create(
        request_number=_new_number(), patient=patient, requested_by=actor, urgency='STAT_EMERGENCY', status=S.USED, bed=bed,
        reserved_by=actor, reserved_at=timezone.now(), admission=admission, used_at=timezone.now(), is_emergency_override=True,
        override_reason=reason, receiving_staff=receiving, notes='Emergency admission from the ED')
    _audit('EMERGENCY_ADMISSION_OVERRIDE', req, actor, bed=bed.bed_number, admission=admission.admission_number,
           reason=reason, receiving=receiving.email)
    return req


# ---------------------------------------------------------------- the queue

def _row(r, user, now):
    return {
        'id': str(r.id), 'number': r.request_number, 'status': r.status, 'urgency': r.urgency,
        'patient': {'id': str(r.patient_id), 'name': f'{r.patient.first_name} {r.patient.last_name}'.strip(), 'uhid': r.patient.uhid},
        'wantedWardType': r.wanted_ward_type, 'wantedBedType': r.wanted_bed_type, 'notes': r.notes,
        'referralId': str(r.referral_id) if r.referral_id else None,
        'requestedBy': r.requested_by.get_full_name() or r.requested_by.email, 'requestedAt': r.created_at.isoformat(),
        'bed': {'id': str(r.bed_id), 'number': r.bed.bed_number, 'ward': (r.bed.ward or (r.bed.room.ward if r.bed.room_id else None)).code
                if (r.bed.ward_id or (r.bed.room_id and r.bed.room.ward_id)) else ''} if r.bed_id else None,
        'reservedBy': (r.reserved_by.get_full_name() or r.reserved_by.email) if r.reserved_by_id else None,
        'expiresAt': r.expires_at.isoformat() if r.expires_at else None,
        'expiringSoon': bool(r.status == S.RESERVED and r.expires_at and r.expires_at - now <= WARN_BEFORE),
        'extensions': len(r.extensions or []),
        'override': {'reason': r.override_reason, 'receiving': r.receiving_staff.get_full_name() if r.receiving_staff_id else '',
                     'by': r.requested_by.get_full_name(), 'admission': r.admission.admission_number if r.admission_id else ''} if r.is_emergency_override else None,
        'canManage': bool(r.bed_id and can_manage_bed(user, r.bed)),
        'canCancel': r.status in LIVE and (r.requested_by_id == user.id or is_ipd_admin(user) or bool(r.bed_id and can_manage_bed(user, r.bed))
                                            or (r.status == S.OPEN and user.role == R.WARD_MANAGER)),
    }


def queue(user, patient_id=None):
    expire_due()
    now = timezone.now()
    live = BedRequest.objects.filter(status__in=LIVE).select_related('patient', 'requested_by', 'reserved_by', 'bed__ward', 'bed__room__ward')
    handovers = BedRequest.objects.filter(is_emergency_override=True, handover_confirmed_at__isnull=True).select_related(
        'patient', 'requested_by', 'receiving_staff', 'bed__ward', 'bed__room__ward', 'admission')
    referrals = AdmissionReferralAdvice.objects.filter(status='PENDING_ADMISSION').exclude(
        patient__bed_requests__status__in=LIVE).select_related('patient').order_by('created_at')
    if patient_id:
        live, handovers, referrals = live.filter(patient_id=patient_id), handovers.filter(patient_id=patient_id), referrals.filter(patient_id=patient_id)
    wards = managed_ward_ids(user)
    emergency = can_emergency_admit(user)
    free = Bed.objects.filter(status=BedStatus.AVAILABLE).filter(Q(ward__is_active=True) | Q(ward__isnull=True, room__ward__is_active=True)).select_related('ward', 'room__ward')
    beds = []
    for b in free.order_by('bed_number'):
        wid = bed_ward_id(b)
        w = b.ward or (b.room.ward if b.room_id else None)
        if wards is None or wid in wards or emergency:   # ED admitters see every free bed (D8)
            beds.append({'id': str(b.id), 'number': b.bed_number, 'type': b.bed_type, 'wardId': str(wid) if wid else None,
                         'ward': w.code if w else '', 'wardName': w.name if w else '', 'wardType': w.ward_type if w else ''})
    rows = [_row(r, user, now) for r in live.order_by('created_at')]
    hand = [_row(r, user, now) for r in handovers.order_by('created_at')]
    return {
        'canReserve': wards is None or bool(wards), 'isAdmin': is_ipd_admin(user),
        'canRequest': user.role in REQUESTERS or is_ipd_admin(user), 'canEmergencyAdmit': can_emergency_admit(user),
        'requests': rows,
        'referrals': [{'id': str(a.id), 'patient': {'id': str(a.patient_id), 'name': f'{a.patient.first_name} {a.patient.last_name}'.strip(),
                                                     'uhid': a.patient.uhid}, 'source': a.referral_source, 'priority': a.priority,
                       'wardType': a.recommended_ward_type, 'diagnosis': a.provisional_diagnosis, 'at': a.created_at.isoformat()} for a in referrals],
        'handovers': hand, 'freeBeds': beds,
        'alerts': {'waiting': sum(1 for r in rows if r['status'] == S.OPEN) + referrals.count(),
                   'expiringSoon': sum(1 for r in rows if r['expiringSoon']), 'handovers': len(hand)},
        'reservationHours': int(RESERVATION.total_seconds() // 3600),
        'receivers': receivers() if emergency else [],
    }


def receivers():
    """Who may receive an ED emergency admission on the ward: IPD Ward Managers, nurses and the IPD admin."""
    from apps.organization.models import StaffDepartmentAssignment
    from .permissions import IPD_DEPARTMENT
    posted = StaffDepartmentAssignment.objects.filter(department__code=IPD_DEPARTMENT, is_active=True).values_list('user_id', flat=True)
    people = User.objects.filter(is_active=True).filter(Q(role=R.WARD_MANAGER) | Q(id__in=posted, role__in=(R.NURSE, R.DEPARTMENT_ADMIN)))
    return [{'id': str(u.id), 'name': u.get_full_name() or u.email, 'role': u.get_role_display()} for u in people.order_by('first_name')]


class BedRequestAccess(BasePermission):
    message = 'Bed requests are for IPD, reception and ED staff.'

    def has_permission(self, request, view):
        from apps.emergency.permissions import is_ed_member
        u = request.user
        return bool(u and u.is_authenticated and (is_ipd_member(u) or u.role in RECEPTION or is_ed_member(u)))


ACTIONS = {'reserve': reserve, 'extend': extend, 'cancel': cancel, 'confirm-handover': confirm_handover}


class BedRequestsView(APIView):
    permission_classes = [BedRequestAccess]

    def get(self, request):
        return Response(queue(request.user, request.query_params.get('patient')))

    def post(self, request):
        act = request.data.get('action')
        try:
            if act == 'create':
                create(request.user, request.data)
            elif act in ACTIONS:
                ACTIONS[act](request.user, request.data)
            else:
                return Response({'error': 'Unknown action.'}, status=400)
        except BedRequestError as e:
            return Response({'error': str(e)}, status=e.status)
        return Response(queue(request.user, request.query_params.get('patient')))
