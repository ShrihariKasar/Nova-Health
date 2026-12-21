"""Bed cleaning (bed-management plan Phase 5, decisions D3 and D10, 10 Nov 2026).

Patient leaves (discharge or bed move) → the bed is Dirty and a cleaning ticket opens → Housekeeping starts → Housekeeping
finishes with the checklist → the ticket waits for the Ward Manager → the Ward Manager verifies (the bed is free again)
or sends it back for re-cleaning with a reason. The bed keeps ONE status (DIRTY_CLEANING) the whole time; the stages
live on the ticket. Housekeeping never frees a bed; the Ward Manager never marks cleaning done. Every step is locked
and audited.

GET  /ipd/cleaning                      Housekeeping: the tickets in their wards. IPD: every open ticket (verify in yours)
POST /ipd/cleaning/{ticket_id}          {action: start} | {action: finish, checklist: {...}, notes?}
                                        {action: verify} | {action: reject, reason}
"""
from django.db import transaction
from django.utils import timezone
from rest_framework.permissions import BasePermission
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.accounts.models import RoleType as R
from apps.organization.housekeeping import housekeeping_wards, is_housekeeping_admin
from apps.organization.models import Bed, BedStatus

from .bed_access import bed_ward_id, can_manage_bed
from .models import IN_HOSPITAL_STATUSES, InpatientAdmission, TerminalBedCleaningTicket, TerminalCleaningStatus as T
from .permissions import is_ipd_member

OPEN = [T.DIRTY_CLEANING, T.IN_PROGRESS, T.INSPECTION_FAILED, T.AWAITING_CHECK]
TO_CLEAN = [T.DIRTY_CLEANING, T.INSPECTION_FAILED]
# the checklist Housekeeping ticks to finish (isolation cleaning adds the UV cycle)
REQUIRED = {'mattressSanitized': 'mattress_sanitized', 'linenChanged': 'linen_changed', 'disinfected': 'side_rails_and_monitors_disinfected'}
OPTIONAL = {'bathroomSanitized': 'bathroom_sanitized', 'curtainsChanged': 'curtains_changed', 'uvCycle': 'uv_germicidal_cycle_run'}


class CleaningError(ValueError):
    status = 400


class NotAllowed(CleaningError):
    status = 403


def _audit(action, t, actor, **details):
    from apps.audit.models import AuditLog
    AuditLog.objects.create(action=action, entity_name='TerminalBedCleaningTicket', entity_id=str(t.id), performed_by=actor,
                            details={'ticket': t.ticket_number, 'bed': t.bed.bed_number, **details})


def may_clean(user, ticket) -> bool:
    if is_housekeeping_admin(user):
        return True
    if getattr(user, 'role', None) != R.HOUSEKEEPING:
        return False
    wards = housekeeping_wards(user)
    return wards is None or ticket.ward_id in wards or bed_ward_id(ticket.bed) in wards


def open_ticket(bed, admission=None, note=''):
    """The bed's open cleaning ticket, or a new one (discharge, bed move, IPD admin correction)."""
    t = TerminalBedCleaningTicket.objects.filter(bed=bed, status__in=OPEN).first()
    if t:
        return t
    ward_id = bed_ward_id(bed) or (admission.current_ward_id if admission else None)
    if not ward_id:
        return None
    return TerminalBedCleaningTicket.objects.create(
        bed=bed, admission=admission, ward_id=ward_id, notes=note,
        cleaning_type='ISOLATION_UV_DEEP_DISINFECTION' if admission and admission.isolation_required else 'STANDARD_TERMINAL')


@transaction.atomic
def act(actor, ticket_id, data):
    t = TerminalBedCleaningTicket.objects.select_for_update().select_related('bed', 'bed__room').filter(id=ticket_id).first() \
        or TerminalBedCleaningTicket.objects.select_for_update().select_related('bed', 'bed__room').filter(ticket_number=str(ticket_id)).first()
    if not t:
        raise CleaningError('That cleaning ticket no longer exists.')
    action, now = str(data.get('action') or '').lower(), timezone.now()
    if action in ('start', 'finish'):
        if not may_clean(actor, t):
            raise NotAllowed('Housekeeping staff working this ward start and finish the cleaning.')
        if action == 'start':
            if t.status not in TO_CLEAN:
                raise CleaningError(f'{t.ticket_number} is {t.get_status_display().lower()}.')
            t.status, t.started_at, t.started_by = T.IN_PROGRESS, now, actor
            t.housekeeper_name = actor.get_full_name() or actor.email
            t.save(update_fields=['status', 'started_at', 'started_by', 'housekeeper_name', 'updated_at'])
            _audit('BED_CLEANING_STARTED', t, actor)
        else:
            if t.status != T.IN_PROGRESS:
                raise CleaningError('Start the cleaning first.')
            ticks = data.get('checklist') or {}
            missing = [k for k in REQUIRED if not ticks.get(k)]
            if 'ISOLATION' in t.cleaning_type and not ticks.get('uvCycle'):
                missing.append('uvCycle')
            if missing:
                raise CleaningError('Tick every required step: mattress, linen, rails and monitors' + (' and the UV cycle (isolation bed)' if 'uvCycle' in missing else '') + '.')
            for k, f in {**REQUIRED, **OPTIONAL}.items():
                setattr(t, f, bool(ticks.get(k)))
            t.status, t.completed_at, t.finished_by = T.AWAITING_CHECK, now, actor
            if data.get('notes'):
                t.notes = f'{t.notes}\n{str(data["notes"]).strip()[:500]}'.strip()
            t.save()
            _audit('BED_CLEANING_FINISHED', t, actor, checklist={k: bool(ticks.get(k)) for k in {**REQUIRED, **OPTIONAL}})
        return t
    if action in ('verify', 'reject'):
        if not can_manage_bed(actor, t.bed):
            raise NotAllowed('The Ward Manager of this ward (or the IPD admin) checks the cleaning.')
        if t.status != T.AWAITING_CHECK:
            raise CleaningError('Housekeeping has not finished this bed yet.')
        if action == 'reject':
            reason = str(data.get('reason') or '').strip()
            if len(reason) < 5:
                raise CleaningError('Say what needs doing again (at least 5 characters).')
            t.status, t.started_at, t.started_by, t.completed_at, t.finished_by = T.DIRTY_CLEANING, None, None, None, None
            t.rejections = [*t.rejections, {'by': actor.email, 'at': now.isoformat(), 'reason': reason[:255]}]
            t.save()
            _audit('BED_CLEANING_SENT_BACK', t, actor, reason=reason)
            return t
        bed = Bed.objects.select_for_update().get(id=t.bed_id)
        t.status, t.verified_by, t.verified_at = T.SANITIZED_CLEAN, actor, now
        t.save(update_fields=['status', 'verified_by', 'verified_at', 'updated_at'])
        released = False
        if (bed.status == BedStatus.DIRTY_CLEANING and not InpatientAdmission.objects.filter(bed=bed, status__in=IN_HOSPITAL_STATUSES).exists()
                and not TerminalBedCleaningTicket.objects.filter(bed=bed, status__in=OPEN).exists()):
            bed.status = BedStatus.AVAILABLE
            bed.current_patient_uhid = bed.current_patient_name = None
            bed.save(update_fields=['status', 'current_patient_uhid', 'current_patient_name', 'updated_at'])
            released = True
        _audit('BED_CLEANING_VERIFIED', t, actor, bed_released=released, bed_status=bed.status)
        return t
    raise CleaningError('Unknown action.')


def _row(t, user):
    w = t.ward
    return {
        'id': str(t.id), 'ticket': t.ticket_number, 'stage': t.status, 'type': t.cleaning_type, 'isolation': 'ISOLATION' in t.cleaning_type,
        'bed': {'id': str(t.bed_id), 'number': t.bed.bed_number, 'status': t.bed.status},
        'ward': {'id': str(t.ward_id), 'code': w.code, 'name': w.name},
        'since': t.vacated_at.isoformat(), 'startedAt': t.started_at.isoformat() if t.started_at else None,
        'startedBy': (t.started_by.get_full_name() if t.started_by_id else '') or t.housekeeper_name,
        'finishedAt': t.completed_at.isoformat() if t.completed_at else None,
        'finishedBy': t.finished_by.get_full_name() if t.finished_by_id else '',
        'sentBack': t.rejections[-1] if t.rejections else None, 'timesSentBack': len(t.rejections or []),
        'canClean': may_clean(user, t), 'canVerify': t.status == T.AWAITING_CHECK and can_manage_bed(user, t.bed),
    }


def worklist(user):
    qs = TerminalBedCleaningTicket.objects.filter(status__in=OPEN).select_related('bed', 'bed__room', 'ward', 'started_by', 'finished_by').order_by('vacated_at')
    if user.role == R.HOUSEKEEPING:
        wards = housekeeping_wards(user)
        if wards is not None:
            qs = qs.filter(ward_id__in=wards)
    rows = [_row(t, user) for t in qs]
    return {'tickets': rows, 'required': list(REQUIRED), 'optional': list(OPTIONAL),
            'alerts': {'toClean': sum(1 for r in rows if r['stage'] in TO_CLEAN and r['canClean']),
                       'toVerify': sum(1 for r in rows if r['canVerify'])}}


class CleaningAccess(BasePermission):
    message = 'Bed cleaning is for Housekeeping and the IPD team.'

    def has_permission(self, request, view):
        u = request.user
        return bool(u and u.is_authenticated and (u.role == R.HOUSEKEEPING or is_housekeeping_admin(u) or is_ipd_member(u)))


class CleaningView(APIView):
    permission_classes = [CleaningAccess]

    def get(self, request):
        return Response(worklist(request.user))

    def post(self, request, pk):
        try:
            act(request.user, pk, request.data)
        except CleaningError as e:
            return Response({'error': str(e)}, status=e.status)
        return Response(worklist(request.user))
