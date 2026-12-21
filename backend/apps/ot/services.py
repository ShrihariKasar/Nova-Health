"""OT workflow (ot-plan.md Phase 2; ot-ipd-integration-spec.md §2.1): request from an admission, schedule into a
theatre slot without double booking, D1 release of the emergency theatre, reschedule and cancel with a reason.
Every status change writes a SurgeryEvent (who, when, from, to, why).
Phase 3: receive in OT behind the pre-op checklist (apps/ot/preop.py), abandon, and the admission's PRE_OP / IN_OT
follow the surgery (spec §2.1, acceptance 3). Phase 4 (in theatre, start / recovery) is in apps/ot/theatre.py."""
from datetime import datetime, time, timedelta

from django.db import transaction
from django.db.models import Q
from django.utils import timezone
from django.utils.dateparse import parse_datetime

from apps.accounts.models import DoctorProfile, RoleType, User
from apps.audit.models import AuditLog
from apps.organization.numbering import next_doc

from .models import (
    AnaesthesiaType, Procedure, SurgeryBooking, SurgeryEvent, SurgeryStatus, SurgeryUrgency, Theatre, TheatreRelease,
)
from .permissions import can_manage_masters, is_ot_member, ot_role, surgeon_user_ids

# a case holds its theatre, surgeon and anaesthetist from SCHEDULED until it leaves theatre
BUSY = (SurgeryStatus.SCHEDULED, SurgeryStatus.RECEIVED_IN_OT, SurgeryStatus.IN_SURGERY)
REQUESTERS = {RoleType.SURGEON, RoleType.DOCTOR, RoleType.HOSPITAL_ADMIN, RoleType.SUPER_ADMIN}
URGENCY_ORDER = {SurgeryUrgency.EMERGENCY: 0, SurgeryUrgency.URGENT: 1, SurgeryUrgency.ELECTIVE: 2}
PAST_GRACE = timedelta(minutes=10)     # a slot may start slightly in the past (booked as the case starts)


class OtError(ValueError):
    pass


class OtDenied(PermissionError):
    pass


# ---------------------------------------------------------------- shapes

def _name(u):
    return u.get_full_name() or u.username if u else None


def surgery_dict(s):
    a = s.admission
    return {
        'id': str(s.id), 'bookingNumber': s.booking_number, 'status': s.status, 'urgency': s.urgency,
        'patient': {'id': str(s.patient_id), 'uhid': s.patient.uhid, 'name': f'{s.patient.first_name} {s.patient.last_name}'.strip()},
        'admissionId': str(a.id) if a else None, 'admissionNumber': a.admission_number if a else None,
        'ward': a.ward_name if a else None, 'bed': a.bed.bed_number if a and a.bed else None,
        'procedureId': str(s.procedure_id) if s.procedure_id else None, 'procedureCode': s.procedure.code if s.procedure else None,
        'procedureName': s.procedure_name, 'expectedMinutes': s.procedure.expected_minutes if s.procedure else None,
        'surgeonId': str(s.primary_surgeon_id) if s.primary_surgeon_id else None,
        'surgeon': f'Dr. {_name(s.primary_surgeon.user)}' if s.primary_surgeon and s.primary_surgeon.user else None,
        'anaesthetistId': str(s.anaesthetist_id) if s.anaesthetist_id else None, 'anaesthetist': _name(s.anaesthetist),
        'anaesthesiaType': s.anaesthesia_type, 'bloodRequired': s.blood_required, 'preOpDiagnosis': s.pre_op_diagnosis or '',
        'theatreId': str(s.theatre_id) if s.theatre_id else None, 'theatreCode': s.theatre.code if s.theatre else None,
        'scheduledStart': s.scheduled_start.isoformat() if s.scheduled_start else None,
        'scheduledEnd': s.scheduled_end.isoformat() if s.scheduled_end else None,
        'requestedBy': _name(s.requested_by), 'requestedAt': s.created_at.isoformat(),
        # who may cancel besides the OT Manager (the requester / the surgeon, spec §2.2)
        'preop': _preop_summary(s),
        'ownerIds': [str(i) for i in {s.requested_by_id, s.primary_surgeon.user_id if s.primary_surgeon else None} if i],
        # Phase 6: sent from the ED
        'edNumber': s.ed_visit.ed_number if s.ed_visit_id else None, 'edCategory': s.ed_category or None,
        'mlc': bool(s.ed_visit_id and s.ed_visit.is_mlc), 'temporaryPatient': bool(getattr(s.patient, 'is_temporary', False)),
        'dueAt': s.due_at.isoformat() if s.due_at else None,
        'overdue': bool(s.due_at and s.status == SurgeryStatus.REQUESTED and timezone.now() > s.due_at),
        'acceptedBy': _name(s.accepted_by), 'acceptedAt': s.accepted_at.isoformat() if s.accepted_at else None,
    }


def _preop_summary(s):
    from .preop import missing, required_items
    if s.status not in (SurgeryStatus.REQUESTED, SurgeryStatus.SCHEDULED):
        return None
    req, gone = required_items(s), missing(s)
    return {'done': len(req) - len(gone), 'required': len(req), 'missing': gone}


def event_dict(e):
    return {'from': e.from_status, 'to': e.to_status, 'by': _name(e.by), 'at': e.at.isoformat(), 'reason': e.reason, 'details': e.details}


def release_dict(r):
    return {'id': str(r.id), 'theatreId': str(r.theatre_id), 'theatreCode': r.theatre.code, 'startsAt': r.starts_at.isoformat(),
            'endsAt': r.ends_at.isoformat(), 'reason': r.reason, 'releasedBy': _name(r.released_by),
            'revoked': r.revoked_at is not None}


def _qs():
    return SurgeryBooking.objects.select_related('patient', 'admission__bed', 'procedure', 'primary_surgeon__user', 'anaesthetist',
                                                 'theatre', 'requested_by', 'ed_visit', 'accepted_by')


# ---------------------------------------------------------------- helpers

def _event(s, actor, old, reason='', **details):
    SurgeryEvent.objects.create(surgery=s, from_status=old, to_status=s.status, by=actor, reason=reason[:500], details=details)


def _reason(d):
    r = str(d.get('reason') or '').strip()
    if len(r) < 3:
        raise OtError('Give the reason.')
    return r


def _when(value, what):
    dt = parse_datetime(str(value or ''))
    if not dt:
        raise OtError(f'Give the {what} as a date and time.')
    return timezone.make_aware(dt) if timezone.is_naive(dt) else dt


def _get(sid, lock=True):
    qs = SurgeryBooking.objects.select_for_update() if lock else SurgeryBooking.objects
    s = qs.filter(id=sid).first()
    if not s:
        raise OtError('Surgery not found.')
    return s


def _may_cancel(actor, s):
    own = s.requested_by_id == actor.id or (s.primary_surgeon and s.primary_surgeon.user_id == actor.id)
    return can_manage_masters(actor) or own


def released(theatre, start, end):
    return TheatreRelease.objects.filter(theatre=theatre, revoked_at__isnull=True, starts_at__lte=start, ends_at__gte=end).exists()


def _check_slot(s, theatre, start, end, anaesthetist):
    """No double booking of the theatre, the surgeon or the anaesthetist; D1 for the emergency theatre."""
    if not theatre.is_active:
        raise OtError(f'{theatre.code} is not in use.')
    if end <= start:
        raise OtError('The end must be after the start.')
    if start < timezone.now() - PAST_GRACE:
        raise OtError('The slot has already passed.')
    if theatre.emergency_reserved and s.urgency != SurgeryUrgency.EMERGENCY and not released(theatre, start, end):
        raise OtError(f'{theatre.code} is reserved for emergencies. Record a release for this time first (D1).')
    clash = SurgeryBooking.objects.filter(status__in=BUSY, scheduled_start__lt=end, scheduled_end__gt=start).exclude(id=s.id)
    hit = clash.filter(theatre=theatre).first()
    if hit:
        raise OtError(f'{theatre.code} is booked then ({hit.booking_number}, {_hm(hit.scheduled_start)}–{_hm(hit.scheduled_end)}).')
    if s.primary_surgeon_id:
        hit = clash.filter(primary_surgeon_id=s.primary_surgeon_id).first()
        if hit:
            raise OtError(f'The surgeon is operating then ({hit.booking_number} in {hit.theatre.code if hit.theatre else "—"}).')
    if anaesthetist:
        hit = clash.filter(anaesthetist=anaesthetist).first()
        if hit:
            raise OtError(f'The anaesthetist is booked then ({hit.booking_number}).')


def _hm(dt):
    return timezone.localtime(dt).strftime('%H:%M')


def _sync_admission(s, actor):
    """The admission follows its surgeries: PRE_OP while one is scheduled, IN_OT while one is in theatre, back to
    ADMITTED when none is. Recovery is still in OT. Only ADMITTED / OBSERVATION / PRE_OP / IN_OT are touched (POST_OP is
    Phase 5)."""
    from apps.ipd.models import AdmissionStatus, InpatientAdmission
    if not s.admission_id:
        return
    adm = InpatientAdmission.objects.select_for_update().get(id=s.admission_id)
    ours = (AdmissionStatus.ADMITTED, AdmissionStatus.OBSERVATION, AdmissionStatus.PRE_OP, AdmissionStatus.IN_OT)
    if adm.status not in ours:
        return
    live = SurgeryBooking.objects.filter(admission_id=adm.id)
    if live.filter(status__in=(SurgeryStatus.RECEIVED_IN_OT, SurgeryStatus.IN_SURGERY, SurgeryStatus.IN_RECOVERY)).exists():
        new = AdmissionStatus.IN_OT
    elif live.filter(status=SurgeryStatus.SCHEDULED).exists():
        new = AdmissionStatus.PRE_OP
    elif adm.status in (AdmissionStatus.PRE_OP, AdmissionStatus.IN_OT):
        new = AdmissionStatus.ADMITTED
    else:
        return
    if adm.status != new:
        old, adm.status = adm.status, new
        adm.save(update_fields=['status', 'updated_at'])
        AuditLog.objects.create(action='IPD_STATUS_FROM_OT', entity_name='InpatientAdmission', entity_id=str(adm.id), performed_by=actor,
                                details={'from': old, 'to': new, 'surgery': s.booking_number})


def _slot(s, d):
    theatre = Theatre.objects.filter(id=d.get('theatreId')).first() if d.get('theatreId') else None
    if not theatre:
        raise OtError('Choose the theatre.')
    start = _when(d.get('start'), 'start')
    if d.get('end'):
        end = _when(d.get('end'), 'end')
    else:
        end = start + timedelta(minutes=(s.procedure.expected_minutes if s.procedure else 60))
    anaesthetist = s.anaesthetist
    if 'anaesthetistId' in d:
        anaesthetist = None
        if d.get('anaesthetistId'):
            anaesthetist = User.objects.filter(id=d['anaesthetistId'], role=RoleType.ANESTHETIST, is_active=True).first()
            if not anaesthetist:
                raise OtError('That anaesthetist was not found.')
    _check_slot(s, theatre, start, end, anaesthetist)
    return theatre, start, end, anaesthetist


# ---------------------------------------------------------------- reads

def can_read(user, admission_id=None):
    if is_ot_member(user):
        return True
    from apps.ipd.permissions import is_ipd_member
    return bool(admission_id) and is_ipd_member(user)          # the ward reads its own patient's surgeries


def surgeries(status=None, admission_id=None):
    qs = _qs()
    if status:
        qs = qs.filter(status=status)
    if admission_id:
        qs = qs.filter(admission_id=admission_id)
    return [surgery_dict(s) for s in qs]


def surgery_detail(sid):
    s = _qs().filter(id=sid).first()
    if not s:
        raise OtError('Surgery not found.')
    from .charges import summary
    return {**surgery_dict(s), 'events': [event_dict(e) for e in s.events.select_related('by')], 'charges': summary(s)}


def board(day=None):
    from .recovery import recovery_lists
    """The theatre list for one day: each theatre's cases in time order, the request queue (emergency first), the
    releases in force that day."""
    day = day or timezone.localdate()
    start = timezone.make_aware(datetime.combine(day, time.min))
    end = start + timedelta(days=1)
    cases = list(_qs().filter(scheduled_start__lt=end, scheduled_end__gt=start)
                 .exclude(status__in=(SurgeryStatus.CANCELLED, SurgeryStatus.REQUESTED)).order_by('scheduled_start'))
    queue = sorted(_qs().filter(status=SurgeryStatus.REQUESTED), key=lambda s: (URGENCY_ORDER.get(s.urgency, 9), s.due_at or s.created_at, s.created_at))
    releases = TheatreRelease.objects.select_related('theatre', 'released_by').filter(
        revoked_at__isnull=True, starts_at__lt=end, ends_at__gt=start)
    theatres = []
    for t in Theatre.objects.filter(is_active=True):
        mine = [surgery_dict(s) for s in cases if s.theatre_id == t.id]
        theatres.append({'id': str(t.id), 'code': t.code, 'name': t.name, 'emergencyReserved': t.emergency_reserved,
                         'cases': mine, 'bookedMinutes': sum(int((s.scheduled_end - s.scheduled_start).total_seconds() // 60)
                                                              for s in cases if s.theatre_id == t.id)})
    return {
        'date': day.isoformat(), 'theatres': theatres, 'queue': [surgery_dict(s) for s in queue],
        'releases': [release_dict(r) for r in releases],
        **recovery_lists(),
        'counts': {'requested': len(queue), 'emergencyWaiting': sum(1 for s in queue if s.urgency == SurgeryUrgency.EMERGENCY),
                   'scheduledToday': sum(1 for s in cases if s.status == SurgeryStatus.SCHEDULED), 'casesToday': len(cases)},
    }


def staff():
    from apps.organization.clinics import surgical_doctor_ids    # doctors of surgical template departments operate too
    surgeons = DoctorProfile.objects.select_related('user').filter(Q(user__role=RoleType.SURGEON) | Q(user_id__in=surgical_doctor_ids()) | Q(user_id__in=surgeon_user_ids()),
                                                                   user__is_active=True)
    anaes = User.objects.filter(role=RoleType.ANESTHETIST, is_active=True)
    return {'surgeons': [{'id': str(d.id), 'userId': str(d.user_id), 'name': f'Dr. {_name(d.user)}'} for d in surgeons],
            'anaesthetists': [{'id': str(u.id), 'name': _name(u)} for u in anaes]}


# ---------------------------------------------------------------- actions

@transaction.atomic
def request_surgery(actor, d):
    """Spec §2.1 row 1: a surgeon / doctor requests surgery from an active admission, from the OT catalogue."""
    from apps.ipd.models import IN_HOSPITAL_STATUSES, InpatientAdmission
    from apps.ipd.permissions import is_ipd_member
    from apps.organization.clinics import surgical_doctor_ids
    if ot_role(actor) not in REQUESTERS or not (is_ipd_member(actor) or is_ot_member(actor) or actor.id in surgical_doctor_ids()):
        raise OtDenied('Only the surgeon or doctor caring for the patient requests surgery.')
    admission = InpatientAdmission.objects.select_related('patient').filter(id=d.get('admissionId')).first() if d.get('admissionId') else None
    if not admission:
        raise OtError('Choose the admission: surgery is requested for an admitted patient.')
    if admission.status not in IN_HOSPITAL_STATUSES or admission.status == 'DISCHARGE_INITIATED':
        raise OtError('The patient is not admitted (or discharge has started).')
    procedure = Procedure.objects.filter(id=d.get('procedureId'), is_active=True).first() if d.get('procedureId') else None
    if not procedure:
        raise OtError('Choose the procedure from the OT catalogue.')
    urgency = str(d.get('urgency') or SurgeryUrgency.ELECTIVE).upper()
    if urgency not in SurgeryUrgency.values:
        raise OtError(f"Urgency must be one of {', '.join(SurgeryUrgency.values)}.")
    anaes = str(d.get('anaesthesiaType') or procedure.default_anaesthesia).upper()
    if anaes not in AnaesthesiaType.values:
        raise OtError(f"Anaesthesia must be one of {', '.join(AnaesthesiaType.values)}.")
    surgeon = None
    if d.get('surgeonId'):
        surgeon = DoctorProfile.objects.select_related('user').filter(Q(user__role=RoleType.SURGEON) | Q(user_id__in=surgeon_user_ids()), id=d['surgeonId']).first()
        if not surgeon:
            raise OtError('That surgeon was not found.')
    elif ot_role(actor) == RoleType.SURGEON:
        surgeon = DoctorProfile.objects.filter(user=actor).first()
    if not surgeon:
        raise OtError('Choose the operating surgeon.')
    open_same = SurgeryBooking.objects.filter(admission=admission, procedure=procedure).exclude(
        status__in=(SurgeryStatus.CANCELLED, SurgeryStatus.CLOSED, SurgeryStatus.ABANDONED)).first()
    if open_same:
        raise OtError(f'{procedure.name} is already open for this admission ({open_same.booking_number}).')
    s = SurgeryBooking.objects.create(
        booking_number=next_doc(SurgeryBooking, 'booking_number', f"SURG-{timezone.localtime().strftime('%Y%m%d')}-", 4),
        patient=admission.patient, admission=admission, procedure=procedure, procedure_name=procedure.name,
        primary_surgeon=surgeon, urgency=urgency, anaesthesia_type=anaes, blood_required=bool(d.get('bloodRequired')),
        pre_op_diagnosis=str(d.get('preOpDiagnosis') or admission.admitting_diagnosis or '')[:2000],
        status=SurgeryStatus.REQUESTED, requested_by=actor,
    )
    _event(s, actor, '', urgency=urgency)
    return s


@transaction.atomic
def schedule(actor, sid, d):
    """Spec §2.1 row 2: the OT Manager (or Surgery Department Admin) gives the case a theatre and a slot."""
    if not can_manage_masters(actor):
        raise OtDenied('Only the OT Manager or the Surgery Department Admin schedules surgery.')
    s = _get(sid)
    if s.status != SurgeryStatus.REQUESTED:
        raise OtError(f'Only a requested surgery is scheduled (this one is {s.get_status_display().lower()}); use reschedule.')
    theatre, start, end, anaes = _slot(s, d)
    old = s.status
    s.theatre, s.scheduled_start, s.scheduled_end, s.anaesthetist, s.status = theatre, start, end, anaes, SurgeryStatus.SCHEDULED
    s.save(update_fields=['theatre', 'scheduled_start', 'scheduled_end', 'anaesthetist', 'status', 'updated_at'])
    _event(s, actor, old, theatre=theatre.code, start=start.isoformat(), end=end.isoformat())
    _sync_admission(s, actor)
    return s


@transaction.atomic
def reschedule(actor, sid, d):
    """Spec §2.1 row 3: move a scheduled case (theatre and / or time), with a reason."""
    if not can_manage_masters(actor):
        raise OtDenied('Only the OT Manager or the Surgery Department Admin moves surgery.')
    s = _get(sid)
    if s.status != SurgeryStatus.SCHEDULED:
        raise OtError('Only a scheduled surgery that has not reached theatre can be moved.')
    reason = _reason(d)
    before = {'theatre': s.theatre.code if s.theatre else None, 'start': s.scheduled_start.isoformat() if s.scheduled_start else None}
    theatre, start, end, anaes = _slot(s, d)
    s.theatre, s.scheduled_start, s.scheduled_end, s.anaesthetist = theatre, start, end, anaes
    s.save(update_fields=['theatre', 'scheduled_start', 'scheduled_end', 'anaesthetist', 'updated_at'])
    _event(s, actor, s.status, reason, moved_from=before, theatre=theatre.code, start=start.isoformat(), end=end.isoformat())
    return s


@transaction.atomic
def cancel(actor, sid, d):
    """Spec §2.1 row 4: before the patient reaches OT, by the OT Manager or the surgeon who owns the request."""
    s = _get(sid)
    if not _may_cancel(actor, s):
        raise OtDenied('Only the OT Manager or the requesting surgeon cancels surgery.')
    if s.status not in (SurgeryStatus.REQUESTED, SurgeryStatus.SCHEDULED):
        raise OtError('Only a surgery that has not reached theatre can be cancelled.')
    reason = _reason(d)
    old, s.status = s.status, SurgeryStatus.CANCELLED
    s.save(update_fields=['status', 'updated_at'])
    _event(s, actor, old, reason)
    _sync_admission(s, actor)
    return s


RECEIVERS = {RoleType.NURSE, RoleType.OT_MANAGER, RoleType.ANESTHETIST, RoleType.HOSPITAL_ADMIN, RoleType.SUPER_ADMIN}
NEVER_OVERRIDDEN = ('SURGICAL_CONSENT', 'ANAESTHESIA_CONSENT', 'FITNESS')   # D4; an unfit patient is not operated


@transaction.atomic
def receive(actor, sid, d):
    """Spec §2.1: SCHEDULED -> RECEIVED_IN_OT by the OT team, with identity and site verified and the pre-op checklist
    complete. An EMERGENCY case may come straight from REQUESTED (given a theatre; the slot starts now) and may be
    received with items missing under an override that names them and gives a reason: never consent or fitness."""
    from .preop import PreOpItem, missing
    if not is_ot_member(actor) or ot_role(actor) not in RECEIVERS:
        raise OtDenied('The OT nurse (or OT Manager / anaesthetist) receives the patient in OT.')
    s = _get(sid)
    direct = s.status == SurgeryStatus.REQUESTED and s.urgency == SurgeryUrgency.EMERGENCY
    if s.status != SurgeryStatus.SCHEDULED and not direct:
        raise OtError('Only a scheduled surgery (or an emergency request) is received in OT.')
    if not (d.get('identityConfirmed') is True and d.get('siteConfirmed') is True):
        raise OtError('Confirm the patient identity (wristband) and the operation site before receiving.')
    gone = missing(s)
    label = lambda items: ', '.join(PreOpItem(i).label.lower() for i in items)
    hard = [i for i in gone if i in NEVER_OVERRIDDEN]
    if hard:
        raise OtError(f'Cannot receive: {label(hard)} not recorded or not fit. Consent and fitness are never overridden (D4).')
    override = None
    if gone:
        if s.urgency != SurgeryUrgency.EMERGENCY:
            raise OtError(f'Pre-op checklist incomplete: {label(gone)}.')
        named = sorted(str(x).upper() for x in (d.get('overrideItems') or []))
        if named != sorted(gone):
            raise OtError(f'The emergency override must name every missing item: {label(gone)}.')
        override = {'items': gone, 'reason': _reason({'reason': d.get('overrideReason')})}
    old, fields = s.status, ['status', 'updated_at']
    if direct:
        theatre = Theatre.objects.filter(id=d.get('theatreId')).first() if d.get('theatreId') else None
        if not theatre:
            raise OtError('Choose the theatre the emergency goes to.')
        start = timezone.now()
        end = start + timedelta(minutes=(s.procedure.expected_minutes if s.procedure else 60))
        _check_slot(s, theatre, start, end, s.anaesthetist)
        s.theatre, s.scheduled_start, s.scheduled_end = theatre, start, end
        fields += ['theatre', 'scheduled_start', 'scheduled_end']
    s.status = SurgeryStatus.RECEIVED_IN_OT
    s.save(update_fields=fields)
    details = {'identityConfirmed': True, 'siteConfirmed': True}
    if override:
        details['emergencyOverride'] = override['items']
    if direct:
        details.update(direct=True, theatre=s.theatre.code)
    _event(s, actor, old, override['reason'] if override else '', **details)
    _sync_admission(s, actor)
    return s


@transaction.atomic
def abandon(actor, sid, d):
    """Spec §2.1: the patient reached OT but is not operated (e.g. unfit on arrival) and goes back to the ward."""
    if not is_ot_member(actor) or ot_role(actor) not in {RoleType.SURGEON, RoleType.ANESTHETIST, RoleType.OT_MANAGER}:
        raise OtDenied('The surgeon, anaesthetist or OT Manager returns a patient un-operated.')
    s = _get(sid)
    if s.status != SurgeryStatus.RECEIVED_IN_OT:
        raise OtError('Only a patient received in OT and not yet in surgery can be returned un-operated.')
    reason = _reason(d)
    old, s.status = s.status, SurgeryStatus.ABANDONED
    s.save(update_fields=['status', 'updated_at'])
    _event(s, actor, old, reason)
    from .charges import post_charges
    post_charges(s, actor, abandoned=True)       # O3: theatre time and items used; no surgeon fee
    _sync_admission(s, actor)
    return s


@transaction.atomic
def release_theatre(actor, theatre_id, d):
    """D1: open an emergency-reserved theatre for a window, with a reason. It lapses at the end of the window."""
    if not can_manage_masters(actor):
        raise OtDenied('Only the OT Manager or the Surgery Department Admin releases the emergency theatre.')
    t = Theatre.objects.filter(id=theatre_id).first()
    if not t:
        raise OtError('Theatre not found.')
    if not t.emergency_reserved:
        raise OtError(f'{t.code} is not reserved for emergencies: no release is needed.')
    start, end = _when(d.get('start'), 'start'), _when(d.get('end'), 'end')
    if end <= start:
        raise OtError('The end must be after the start.')
    if end - start > timedelta(hours=24):
        raise OtError('A release lasts at most 24 hours.')
    r = TheatreRelease.objects.create(theatre=t, starts_at=start, ends_at=end, reason=_reason(d), released_by=actor)
    AuditLog.objects.create(action='OT_THEATRE_RELEASED', entity_name='TheatreRelease', entity_id=str(r.id), performed_by=actor,
                            details={'theatre': t.code, 'start': start.isoformat(), 'end': end.isoformat(), 'reason': r.reason})
    return r


@transaction.atomic
def revoke_release(actor, release_id):
    """Ends a release early. Cases already booked inside it keep their slot (they were booked under the release)."""
    if not can_manage_masters(actor):
        raise OtDenied('Only the OT Manager or the Surgery Department Admin revokes a release.')
    r = TheatreRelease.objects.select_for_update().select_related('theatre').filter(id=release_id).first()
    if not r or r.revoked_at:
        raise OtError('No release in force with that id.')
    r.revoked_at, r.revoked_by = timezone.now(), actor
    r.save(update_fields=['revoked_at', 'revoked_by'])
    AuditLog.objects.create(action='OT_THEATRE_RELEASE_REVOKED', entity_name='TheatreRelease', entity_id=str(r.id), performed_by=actor,
                            details={'theatre': r.theatre.code})
    return r
