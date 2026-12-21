"""Entered on behalf of a doctor, and the co-sign (doctor-access plan, Phase 6; plan of 6 Nov 2026).

Who may put a round note or a CPOE order under a doctor's name, and what happens then:
- The doctor themself: their own entry, nothing to sign.
- Another doctor (e.g. the resident) for a doctor on the patient's care team: saved and in force at once, ON_BEHALF,
  waiting for that doctor's co-sign.
- An assistant (Doctor Assistant) for a doctor they are assigned to (the OPD assistant link, opd.AssistantAssignment),
  on that doctor's care-team patient: round notes only, waiting for the co-sign.
- A nurse or ward manager: CPOE orders only, as a VERBAL order with the read-back confirmed; in force at once, waiting
  for the co-sign.
- Medicines, blood and discharge are never entered this way (their own endpoints, unchanged).
Nothing is put under a doctor's name silently any more: every entry records who typed it (`entered_by`).
The named doctor signs or rejects; a rejected order is stopped, a rejected note stays in the record marked rejected.
Unsigned after 24 hours it is overdue: red for the doctor and on the ward.
"""
from datetime import timedelta

from django.db import transaction
from django.db.models import Q
from django.utils import timezone

from apps.accounts.models import DoctorProfile, RoleType
from apps.audit.models import AuditLog

from . import care_team as ct
from .models import InpatientClinicalRound, InpatientCpoeDirective, InpatientVitals

ROUND, CPOE, VITALS = 'round', 'cpoe', 'vitals'
OVERDUE = timedelta(hours=24)
DOCTORS = {RoleType.DOCTOR, RoleType.SURGEON}
NURSES = {RoleType.NURSE, RoleType.WARD_MANAGER}
TEAM_DOCTOR_JOBS = ('PRIMARY', 'SURGEON', 'CONSULTANT', 'RESIDENT')


class CosignError(Exception):
    def __init__(self, message, status=400):
        super().__init__(message)
        self.status = status


def _name(u):
    return (u.get_full_name() or u.username) if u else ''


def _team_doctor(admission, doctor):
    ct.sync(admission)
    return admission.care_team.filter(user_id=doctor.user_id, ended_at__isnull=True, job__in=TEAM_DOCTOR_JOBS).exists()


def author(actor, admission, kind, doctor_id=None, verbal=False, read_back=False):
    """(doctor profile the entry is under, entry_mode). Raises CosignError when the actor may not enter it."""
    own = getattr(actor, 'doctor_profile', None) if actor.role in DOCTORS else None
    # the doctor's profile id, or their user id (the care-team screen knows people by user id)
    chosen = (DoctorProfile.objects.select_related('user').filter(Q(id=doctor_id) | Q(user_id=doctor_id)).first()
              if doctor_id and len(str(doctor_id)) == 36 else None)
    if doctor_id and not chosen:
        raise CosignError('That doctor was not found.')
    if own and (chosen is None or chosen.id == own.id):
        return own, ''
    if chosen is None:
        raise CosignError('Choose the doctor this is entered for (a doctor on the patient\'s care team).')
    if not _team_doctor(admission, chosen):
        raise CosignError(f'Dr. {_name(chosen.user)} is not on this patient\'s care team.')
    if actor.role in DOCTORS:
        return chosen, 'ON_BEHALF'
    if actor.role == RoleType.DOCTOR_ASSISTANT:
        if kind != ROUND:
            raise CosignError('An assistant writes round notes for their doctor; orders are entered by a doctor or as a nurse\'s verbal order.', 403)
        from apps.opd.models import AssistantAssignment
        if not AssistantAssignment.objects.filter(assistant=actor, doctor=chosen, active=True).exists():
            raise CosignError(f'You are not assigned to Dr. {_name(chosen.user)}.', 403)
        return chosen, 'ON_BEHALF'
    if actor.role in NURSES:
        if kind != CPOE:
            raise CosignError('A round note is written by a doctor, or by their assistant for them.', 403)
        if not (verbal and read_back):
            raise CosignError('A nurse enters an order only as a verbal order, after reading it back to the doctor.', 403)
        return chosen, 'VERBAL'
    raise CosignError('Only doctors, their assistants (notes) and nurses (verbal orders) enter these for a doctor.', 403)


def vitals_doctor(actor, admission):
    """21 Nov 2026: the doctor an assistant's vitals wait for: a doctor they are linked to who is on this patient's care team."""
    from apps.opd.models import AssistantAssignment
    for link in AssistantAssignment.objects.filter(assistant=actor, active=True).select_related('doctor__user'):
        if _team_doctor(admission, link.doctor):
            return link.doctor
    raise CosignError('This patient is not under a doctor you are linked to.', 403)


def _doctor(obj, kind):
    return obj.doctor if kind == ROUND else obj.for_doctor if kind == VITALS else obj.ordered_by


def stamp(obj, actor, mode):
    """Set who typed it and whether it waits for the co-sign (call before the first save)."""
    obj.entered_by = actor if getattr(actor, 'is_authenticated', False) else None
    obj.entry_mode = mode
    obj.cosign_status = 'PENDING' if mode else ''


def audit_entry(obj, kind, actor):
    if obj.entry_mode:
        doctor = obj.doctor if kind == ROUND else obj.ordered_by
        AuditLog.objects.create(action='IPD_ENTERED_FOR_DOCTOR', entity_name=type(obj).__name__, entity_id=str(obj.id),
                                performed_by=actor, details={'kind': kind, 'mode': obj.entry_mode, 'for': _name(doctor.user),
                                                             'admission': obj.admission.admission_number})


# ---------------------------------------------------------------- the co-sign

def _summary(obj, kind):
    if kind == VITALS:
        return (f'Vitals: BP {obj.systolic_bp}/{obj.diastolic_bp}, pulse {obj.pulse_bpm}, RR {obj.respiratory_rate}, '
                f'temp {obj.temperature_f}°F, SpO₂ {obj.spo2_percent}%, MEWS {obj.mews_score}')
    if kind == ROUND:
        return f'{obj.get_round_type_display()}: {(obj.assessment or obj.subjective_notes or "")[:120]}'
    return f'{obj.get_order_type_display()}: {(obj.directive_text or "")[:120]}'


def _row(obj, kind, now):
    doctor = _doctor(obj, kind)
    a = obj.admission
    return {'kind': kind, 'id': str(obj.id), 'admissionId': str(a.id), 'admissionNumber': a.admission_number,
            'patient': f'{a.patient.first_name} {a.patient.last_name}'.strip(), 'ward': a.ward_name, 'bed': a.bed.bed_number if a.bed else '',
            'what': _summary(obj, kind), 'mode': 'ON_BEHALF' if kind == VITALS else obj.entry_mode,
            'enteredBy': _name(obj.nurse if kind == VITALS else obj.entered_by), 'doctor': _name(doctor.user),
            'at': obj.created_at.isoformat(), 'overdue': now - obj.created_at > OVERDUE}


def _pending(**filters):
    rounds = InpatientClinicalRound.objects.filter(cosign_status='PENDING', **{k.replace('DOC', 'doctor'): v for k, v in filters.items()})
    orders = InpatientCpoeDirective.objects.filter(cosign_status='PENDING', **{k.replace('DOC', 'ordered_by'): v for k, v in filters.items()})
    vitals = InpatientVitals.objects.filter(cosign_status='PENDING', **{k.replace('DOC', 'for_doctor'): v for k, v in filters.items()})
    rel = ('admission__patient', 'admission__bed', 'entered_by')
    return ([(r, ROUND) for r in rounds.select_related('doctor__user', *rel)] + [(o, CPOE) for o in orders.select_related('ordered_by__user', *rel)]
            + [(v, VITALS) for v in vitals.select_related('for_doctor__user', 'nurse', 'admission__patient', 'admission__bed')])


def queue(user):
    """What waits for this doctor's co-sign, oldest first."""
    now = timezone.now()
    rows = [_row(o, k, now) for o, k in _pending(DOC__user=user)]
    return sorted(rows, key=lambda r: r['at'])


def ward_overdue():
    """Entries waiting more than 24 hours for any doctor (the ward manager's list)."""
    now = timezone.now()
    rows = [_row(o, k, now) for o, k in _pending(created_at__lt=now - OVERDUE)]
    return sorted(rows, key=lambda r: r['at'])


@transaction.atomic
def decide(user, kind, pk, sign, note=''):
    model = {ROUND: InpatientClinicalRound, CPOE: InpatientCpoeDirective, VITALS: InpatientVitals}.get(kind)
    if model is None:
        raise CosignError('Unknown entry.')
    obj = model.objects.select_for_update().select_related('admission').filter(id=pk).first()
    if not obj:
        raise CosignError('Not found.', 404)
    doctor = _doctor(obj, kind)
    if not doctor or doctor.user_id != user.id:
        raise CosignError('Only the doctor it was entered for signs it.', 403)
    if obj.cosign_status != 'PENDING':
        raise CosignError('This entry is not waiting for a co-sign.', 409)
    note = str(note or '').strip()
    if not sign and len(note) < 5:
        raise CosignError('Give the reason for rejecting (at least 5 characters).')
    obj.cosign_status = 'SIGNED' if sign else 'REJECTED'
    obj.cosigned_by, obj.cosigned_at, obj.cosign_note = user, timezone.now(), note[:255]
    fields = ['cosign_status', 'cosigned_by', 'cosigned_at', 'cosign_note']
    if not sign and kind == CPOE and obj.is_active:   # a rejected order stops now
        obj.is_active, obj.discontinued_at, obj.discontinued_by = False, timezone.now(), user
        obj.discontinuation_reason = f'Rejected at co-sign: {note}'[:255]
        fields += ['is_active', 'discontinued_at', 'discontinued_by', 'discontinuation_reason']
    obj.save(update_fields=fields)
    AuditLog.objects.create(action='IPD_COSIGNED' if sign else 'IPD_COSIGN_REJECTED', entity_name=model.__name__, entity_id=str(obj.id),
                            performed_by=user, details={'kind': kind, 'admission': obj.admission.admission_number, 'note': note,
                                                        'entered_by': _name(obj.nurse if kind == VITALS else obj.entered_by),
                                                        'mode': 'ON_BEHALF' if kind == VITALS else obj.entry_mode})
    return obj
