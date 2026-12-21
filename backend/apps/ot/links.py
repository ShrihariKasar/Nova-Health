"""OT Phase 6 — the Emergency Department connection (ot-plan.md §5, R5, D3; emergency plan rule E1).

- The ED doctor's "To OT" disposition (apps/emergency/disposition.decide) calls `request_from_ed`: an EMERGENCY
  surgery request for the ED patient (a temporary ER patient is fine; the UHID merge later moves the surgery with every
  other record), with the procedure from the OT catalogue and Category 1 / 2 / 3 (due in 30 min / 2 h / 24 h).
  Revising the disposition withdraws the request while the patient has not reached OT.
- D3: the OT Manager or the Surgery Department Admin (the on-call in-charge) accepts it in one step: theatre, surgeon,
  anaesthetist, slot starting now. The anaesthetist is told by the board; they do not accept.
- The ED tile shows the surgery's live status (`ed_summary`); ED Lab / imaging orders count on the pre-op checklist.
- No admission exists yet: the anaesthetist's fit for ward raises the IPD bed request (`request_postop_bed`, ICU / HDU
  / ward). When IPD admits from it, `on_admitted` links the admission (status follows the surgery) and carries the
  ED's MLC record. Hand-over to the ward waits for that admission."""
from datetime import timedelta

from django.db import transaction
from django.db.models import Q
from django.utils import timezone

from apps.accounts.models import DoctorProfile, RoleType
from apps.audit.models import AuditLog
from apps.organization.numbering import next_doc

from .models import EdCategory, Procedure, SurgeryBooking, SurgeryStatus, SurgeryUrgency, Theatre
from .permissions import can_manage_masters, surgeon_user_ids
from .services import OtDenied, OtError, _event, _get, _name, _sync_admission, schedule

CATEGORY_MINUTES = {EdCategory.CAT_1: 30, EdCategory.CAT_2: 120, EdCategory.CAT_3: 24 * 60}
CLOSED = (SurgeryStatus.CANCELLED, SurgeryStatus.CLOSED, SurgeryStatus.ABANDONED)
WITHDRAWABLE = (SurgeryStatus.REQUESTED, SurgeryStatus.SCHEDULED)
POSTOP_WARD = {'WARD': 'Surgical Ward', 'HDU': 'HDU', 'ICU': 'ICU'}


def open_for_visit(visit):
    return SurgeryBooking.objects.filter(ed_visit=visit).exclude(status__in=CLOSED).order_by('-created_at').first()


def _surgeon(d):
    if not d.get('surgeonId'):
        return None
    doc = DoctorProfile.objects.select_related('user').filter(Q(user__role=RoleType.SURGEON) | Q(user_id__in=surgeon_user_ids()), id=d['surgeonId']).first()
    if not doc:
        raise OtError('That surgeon was not found.')
    return doc


# ---------------------------------------------------------------- ED -> OT

def request_from_ed(visit, by, diagnosis, d):
    """Called inside the ED decision's transaction. Returns the (new or updated) request."""
    procedure = Procedure.objects.filter(id=d.get('procedureId'), is_active=True).first() if d.get('procedureId') else None
    if not procedure:
        raise OtError('Choose the procedure from the OT catalogue.')
    category = str(d.get('category') or '').upper()
    if category not in EdCategory.values:
        raise OtError('Choose the category: 1 (within 30 min), 2 (within 2 h) or 3 (within 24 h).')
    surgeon = _surgeon(d)
    now = timezone.now()
    s = open_for_visit(visit)
    if s and s.status != SurgeryStatus.REQUESTED:
        if s.procedure_id != procedure.id or s.ed_category != category:
            raise OtError(f'OT has already scheduled {s.booking_number}; ask the OT Manager to change it.')
        return s
    diag = '; '.join(x for x in (diagnosis, visit.chief_complaint) if x)[:2000]
    if s:          # still a request: the doctor revised it
        s.procedure, s.procedure_name, s.ed_category = procedure, procedure.name, category
        s.anaesthesia_type, s.pre_op_diagnosis = procedure.default_anaesthesia, diag
        s.due_at = s.created_at + timedelta(minutes=CATEGORY_MINUTES[category])
        s.primary_surgeon = surgeon or s.primary_surgeon
        s.save()
        AuditLog.objects.create(action='OT_ED_REQUEST_REVISED', entity_name='SurgeryBooking', entity_id=str(s.id), performed_by=by,
                                details={'category': category, 'procedure': procedure.code})
        return s
    s = SurgeryBooking.objects.create(
        booking_number=next_doc(SurgeryBooking, 'booking_number', f"SURG-{timezone.localtime().strftime('%Y%m%d')}-", 4),
        patient=visit.patient, ed_visit=visit, procedure=procedure, procedure_name=procedure.name, primary_surgeon=surgeon,
        urgency=SurgeryUrgency.EMERGENCY, ed_category=category, due_at=now + timedelta(minutes=CATEGORY_MINUTES[category]),
        anaesthesia_type=procedure.default_anaesthesia, pre_op_diagnosis=diag, status=SurgeryStatus.REQUESTED, requested_by=by,
    )
    _event(s, by, '', urgency='EMERGENCY', source='ED', edNumber=visit.ed_number, category=category, mlc=visit.is_mlc)
    return s


def withdraw_for_ed(visit, by):
    """The ED doctor changed the disposition away from OT."""
    s = open_for_visit(visit)
    if not s:
        return None
    if s.status not in WITHDRAWABLE:
        raise OtError(f'The patient is already in OT ({s.booking_number}); the disposition cannot change.')
    old, s.status = s.status, SurgeryStatus.CANCELLED
    s.save(update_fields=['status', 'updated_at'])
    _event(s, by, old, 'ED disposition changed', source='ED')
    return s


def ed_summary(visit):
    """What the ED tile shows for a patient sent to OT."""
    s = SurgeryBooking.objects.select_related('theatre', 'accepted_by').filter(ed_visit=visit).order_by('-created_at').first()
    if not s:
        return None
    return {'bookingNumber': s.booking_number, 'status': s.status, 'statusLabel': s.get_status_display(), 'procedure': s.procedure_name,
            'category': s.ed_category, 'dueAt': s.due_at.isoformat() if s.due_at else None,
            'overdue': bool(s.due_at and s.status == SurgeryStatus.REQUESTED and timezone.now() > s.due_at),
            'theatre': s.theatre.code if s.theatre else None, 'start': s.scheduled_start.isoformat() if s.scheduled_start else None,
            'acceptedBy': _name(s.accepted_by)}


# ---------------------------------------------------------------- D3 accept

@transaction.atomic
def accept(actor, sid, d):
    """D3: the on-call OT Manager / in-charge accepts an emergency request — theatre (the emergency theatre by default),
    surgeon, anaesthetist; the slot starts now."""
    if not can_manage_masters(actor):
        raise OtDenied('The on-call OT Manager or OT in-charge accepts an emergency (D3).')
    s = _get(sid)
    if s.status != SurgeryStatus.REQUESTED or s.urgency != SurgeryUrgency.EMERGENCY:
        raise OtError('Only an emergency request waiting for a theatre is accepted.')
    theatre_id = d.get('theatreId') or Theatre.objects.filter(is_active=True, emergency_reserved=True).values_list('id', flat=True).first()
    if not theatre_id:
        raise OtError('Choose the theatre.')
    surgeon = _surgeon(d) or s.primary_surgeon
    if not surgeon:
        raise OtError('Choose the operating surgeon.')
    if surgeon != s.primary_surgeon:
        s.primary_surgeon = surgeon
        s.save(update_fields=['primary_surgeon', 'updated_at'])
    body = {'theatreId': str(theatre_id), 'start': timezone.now().isoformat()}
    if d.get('anaesthetistId'):
        body['anaesthetistId'] = d['anaesthetistId']
    s = schedule(actor, sid, body)
    s.accepted_by, s.accepted_at = actor, timezone.now()
    s.save(update_fields=['accepted_by', 'accepted_at', 'updated_at'])
    AuditLog.objects.create(action='OT_EMERGENCY_ACCEPTED', entity_name='SurgeryBooking', entity_id=str(s.id), performed_by=actor,
                            details={'theatre': s.theatre.code, 'category': s.ed_category,
                                     'minutesWaited': int((s.accepted_at - s.created_at).total_seconds() // 60)})
    return s


# ---------------------------------------------------------------- pre-op: ED orders count (no admission yet)

def ed_investigations(s):
    """The ED's Lab / imaging orders: a linked Lab order counts until it is reported; an unlinked one while ORDERED."""
    from apps.emergency import links as ed_links
    from apps.emergency.models import EdOrder, OrderKind, OrderStatus
    pending, done = [], 0
    for o in EdOrder.objects.select_related('lab_order').filter(visit_id=s.ed_visit_id, kind__in=(OrderKind.LAB, OrderKind.IMAGING)):
        lab = o.lab_order
        if lab:
            if lab.status in ed_links.REPORTED:
                done += 1
            elif lab.status != 'CANCELLED':
                pending.append({'number': lab.order_number, 'type': o.kind, 'test': o.name, 'status': lab.status})
        elif o.status == OrderStatus.DONE:
            done += 1
        elif o.status == OrderStatus.ORDERED:
            pending.append({'number': 'ED', 'type': o.kind, 'test': o.name, 'status': o.status})
    critical = ed_links.unacked_critical([s.ed_visit_id]).get(s.ed_visit_id, 0)
    return {'available': True, 'source': 'ED', 'pending': pending, 'completed': done,
            'unacknowledgedCritical': [{'number': 'ED', 'type': 'LAB', 'test': f'{critical} critical result(s) not acknowledged in ED', 'status': 'CRITICAL'}] if critical else []}


# ---------------------------------------------------------------- after surgery: the IPD bed

def request_postop_bed(s, actor, destination):
    """Fit for ward on a case with no admission: ask IPD for the bed (the ward station's referral queue)."""
    from apps.ipd.models import AdmissionReferralAdvice, AdmissionReferralSource
    if s.admission_id:
        return None
    ward = POSTOP_WARD.get(destination, 'Surgical Ward')
    r = s.postop_referral
    if r and r.status == 'PENDING_ADMISSION':
        r.recommended_ward_type = ward
        r.save(update_fields=['recommended_ward_type'])
        return r
    r = AdmissionReferralAdvice.objects.create(
        patient=s.patient, referral_source=AdmissionReferralSource.EMERGENCY, status='PENDING_ADMISSION',
        referring_doctor=s.primary_surgeon, recommended_ward_type=ward, priority='STAT_EMERGENCY',
        provisional_diagnosis=s.pre_op_diagnosis or s.procedure_name,
        clinical_notes=f'Post-op from OT: {s.procedure_name} ({s.booking_number}), in recovery; fit for {destination.lower()}.'
                       + (f' ED visit {s.ed_visit.ed_number}.' if s.ed_visit_id else ''))
    s.postop_referral = r
    s.save(update_fields=['postop_referral', 'updated_at'])
    AuditLog.objects.create(action='OT_POSTOP_BED_REQUESTED', entity_name='SurgeryBooking', entity_id=str(s.id), performed_by=actor,
                            details={'referral': str(r.id), 'ward': ward})
    return r


def surgery_for_referral(referral_id, patient):
    if not referral_id:
        return None
    return SurgeryBooking.objects.select_related('ed_visit').filter(postop_referral_id=referral_id, patient=patient,
                                                                     admission__isnull=True).first()


def on_admitted(s, admission, by):
    """IPD admitted the post-op patient from the OT bed request: the surgery now belongs to this admission."""
    s = SurgeryBooking.objects.select_for_update().get(pk=s.pk)
    s.admission = admission
    s.save(update_fields=['admission', 'updated_at'])
    AuditLog.objects.create(action='OT_ADMISSION_LINKED', entity_name='SurgeryBooking', entity_id=str(s.id), performed_by=by,
                            details={'admission': admission.admission_number})
    _sync_admission(s, by)                     # in recovery -> the admission shows IN_OT until the hand-over
    if s.ed_visit_id and s.ed_visit.is_mlc:
        from apps.emergency.legal import carry_to_ipd
        carry_to_ipd(s.ed_visit, admission)
    return s

