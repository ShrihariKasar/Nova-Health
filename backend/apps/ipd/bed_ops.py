"""IPD bed status board and bed operations (bed-management plan Phase 3, decisions 10 Nov 2026).

GET  /ipd/bed-status            every bed in the active wards: status, equipment, patient, open cleaning ticket, and
                                whether this person may run it (IPD members read; actions follow can_manage_bed)
POST /ipd/bed-status/{bed_id}   {action: maintenance-on, reason}       a free bed out of service (Ward Manager / IPD admin)
                                {action: maintenance-off, reason?}     back in service
                                {action: equipment, equipment: {...}}  the bed's equipment flags
                                {action: correct, status, reason}      IPD admin only: fix a stuck status

One authoritative status stays on the bed (decision D10): cleaning stages live on the cleaning ticket, never as bed
statuses. A bed with a patient in it is never released or taken out of service (D9): only the admission and discharge
workflows move it. Every change is audit-logged with who, why, and the status before and after.
"""
from django.db import transaction
from django.db.models import Q
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.organization.models import Bed, BedStatus

from .bed_access import IpdMemberRead, bed_ward_id, can_manage_bed, is_ipd_admin, managed_ward_ids
from .models import IN_HOSPITAL_STATUSES, InpatientAdmission, TerminalBedCleaningTicket, TerminalCleaningStatus

EQUIPMENT = {'monitor': 'has_multipara_monitor', 'ventilator': 'has_ventilator', 'pipedO2': 'has_piped_o2', 'suction': 'has_suction',
             'airMattress': 'has_air_mattress', 'fowler': 'has_electric_fowler'}
# what the IPD admin may correct a bed to; Reserved comes with bed requests (Phase 4)
CORRECTABLE = [BedStatus.AVAILABLE, BedStatus.DIRTY_CLEANING, BedStatus.MAINTENANCE, BedStatus.OCCUPIED]
OPEN_TICKET = [TerminalCleaningStatus.DIRTY_CLEANING, TerminalCleaningStatus.IN_PROGRESS, TerminalCleaningStatus.INSPECTION_FAILED,
               TerminalCleaningStatus.AWAITING_CHECK]


class BedOpError(ValueError):
    status = 400


class NotYours(BedOpError):
    status = 403


def _audit(action, bed, actor, **details):
    from apps.audit.models import AuditLog
    AuditLog.objects.create(action=action, entity_name='Bed', entity_id=str(bed.id), performed_by=actor,
                            details={'bed': bed.bed_number, **details})


def patient_in(bed):
    """The admission holding this bed now (still in hospital), or None."""
    return InpatientAdmission.objects.filter(bed=bed, status__in=IN_HOSPITAL_STATUSES).select_related('patient').first()


def _reason(r, minimum=5):
    r = str(r or '').strip()
    if len(r) < minimum:
        raise BedOpError(f'Give the reason (at least {minimum} characters).')
    return r[:255]


def _set_status(bed, status, adm=None):
    bed.status = status
    if status == BedStatus.OCCUPIED and adm:
        bed.current_patient_uhid = adm.patient.uhid
        bed.current_patient_name = f'{adm.patient.first_name} {adm.patient.last_name}'.strip()
    elif status != BedStatus.OCCUPIED:
        bed.current_patient_uhid = bed.current_patient_name = None
    bed.save(update_fields=['status', 'current_patient_uhid', 'current_patient_name', 'updated_at'])


@transaction.atomic
def operate(actor, bed_id, data):
    bed = Bed.objects.select_for_update().select_related('room', 'ward').get(id=bed_id)   # one change at a time per bed
    action = data.get('action')
    if action == 'correct':
        if not is_ipd_admin(actor):
            raise NotYours('Only the IPD admin corrects a bed status.')
    elif not can_manage_bed(actor, bed):
        raise NotYours(f'{bed.bed_number} is not in a ward you manage.')
    before = bed.status
    adm = patient_in(bed)

    if action == 'maintenance-on':
        reason = _reason(data.get('reason'))
        if adm or bed.status != BedStatus.AVAILABLE:
            raise BedOpError(f'Only a free bed goes into maintenance; {bed.bed_number} is {bed.get_status_display().lower()}.')
        _set_status(bed, BedStatus.MAINTENANCE)
        _audit('BED_MAINTENANCE_ON', bed, actor, before=before, after=bed.status, reason=reason)
    elif action == 'maintenance-off':
        if bed.status != BedStatus.MAINTENANCE:
            raise BedOpError(f'{bed.bed_number} is not in maintenance.')
        _set_status(bed, BedStatus.AVAILABLE)
        _audit('BED_MAINTENANCE_OFF', bed, actor, before=before, after=bed.status, note=str(data.get('reason') or '').strip()[:255])
    elif action == 'equipment':
        flags = data.get('equipment') or {}
        changed = {}
        for key, field in EQUIPMENT.items():
            if key in flags and bool(flags[key]) != getattr(bed, field):
                changed[key] = bool(flags[key])
                setattr(bed, field, bool(flags[key]))
        if not changed:
            raise BedOpError('Nothing changed.')
        bed.save(update_fields=[EQUIPMENT[k] for k in changed] + ['updated_at'])
        _audit('BED_EQUIPMENT_CHANGED', bed, actor, changed=changed)
    elif action == 'correct':
        reason = _reason(data.get('reason'))
        target = str(data.get('status') or '').upper()
        if target not in CORRECTABLE:
            raise BedOpError('Correct to Available, Dirty, Maintenance or Occupied.')
        if target == before:
            raise BedOpError(f'{bed.bed_number} is already {bed.get_status_display().lower()}.')
        if adm and target != BedStatus.OCCUPIED:
            raise BedOpError(f'{adm.patient.first_name} {adm.patient.last_name} ({adm.admission_number}) is in {bed.bed_number}. '
                             'A bed with a patient is freed only by discharge or a bed move.')
        from .models import BedRequest
        live = BedRequest.objects.filter(bed=bed, status='RESERVED').first()
        if live:
            raise BedOpError(f'{bed.bed_number} is reserved for {live.patient.first_name} {live.patient.last_name} ({live.request_number}). '
                             'Cancel the reservation under Bed requests instead.')
        if not adm and target == BedStatus.OCCUPIED:
            raise BedOpError(f'No patient is admitted to {bed.bed_number}; a bed becomes occupied only through an admission.')
        _set_status(bed, target, adm)
        if target == BedStatus.DIRTY_CLEANING:   # housekeeping gets the job (an open ticket is reused)
            from .cleaning import open_ticket
            open_ticket(bed, note=f'Raised by an IPD admin status correction: {reason}')
        _audit('BED_STATUS_CORRECTED', bed, actor, before=before, after=target, reason=reason)
    else:
        raise BedOpError('Unknown action.')
    return bed


def board(user):
    from .bed_requests import expire_due
    expire_due()
    wards = managed_ward_ids(user)
    beds = list(Bed.objects.filter(Q(ward__is_active=True) | Q(ward__isnull=True, room__ward__is_active=True))
                .select_related('ward', 'room__ward').order_by('bed_number'))
    in_bed = {a.bed_id: a for a in InpatientAdmission.objects.filter(bed__in=beds, status__in=IN_HOSPITAL_STATUSES).select_related('patient')}
    tickets = {}
    for t in TerminalBedCleaningTicket.objects.filter(bed__in=beds, status__in=OPEN_TICKET).order_by('vacated_at'):
        tickets[t.bed_id] = t
    rows = []
    for b in beds:
        a, t = in_bed.get(b.id), tickets.get(b.id)
        wid, w = bed_ward_id(b), b.ward or (b.room.ward if b.room_id else None)
        rows.append({
            'id': str(b.id), 'number': b.bed_number, 'type': b.bed_type, 'status': b.status,
            'ward': {'id': str(wid) if wid else None, 'code': w.code if w else '', 'name': w.name if w else ''},
            'room': b.room.room_number if b.room_id else None,
            'equipment': {k: getattr(b, f) for k, f in EQUIPMENT.items()},
            'patient': {'name': f'{a.patient.first_name} {a.patient.last_name}'.strip(), 'uhid': a.patient.uhid,
                        'admission': a.admission_number} if a else None,
            'cleaning': {'id': str(t.id), 'ticket': t.ticket_number, 'stage': t.status, 'since': t.vacated_at.isoformat(),
                         'startedAt': t.started_at.isoformat() if t.started_at else None} if t else None,
            'canManage': wards is None or (wid in wards),
        })
    rows.sort(key=lambda r: (r['ward']['code'], r['number']))
    return {'isAdmin': is_ipd_admin(user), 'beds': rows, 'statuses': [s for s, _ in BedStatus.choices], 'correctable': CORRECTABLE}


class BedStatusBoardView(APIView):
    permission_classes = [IpdMemberRead]

    def get(self, request):
        return Response(board(request.user))

    def post(self, request, pk):
        try:
            operate(request.user, pk, request.data)
        except Bed.DoesNotExist:
            return Response({'error': 'That bed no longer exists.'}, status=404)
        except BedOpError as e:
            return Response({'error': str(e)}, status=e.status)
        return Response(board(request.user))
